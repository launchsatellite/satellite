import { useId, useRef, useState, type KeyboardEvent } from "react";
import {
  bridgeLimits,
  type CustomAgent,
  type CustomAgentId,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";

interface CustomAgentsProps {
  agents: readonly CustomAgent[];
  onAgents: (agents: readonly CustomAgent[]) => void;
}
interface Draft {
  id: CustomAgentId | null;
  name: string;
  start: string;
  message: string;
  resume: string;
}

const note = "text-[12px] text-dim";
const emptyDraft: Draft = { id: null, name: "", start: "", message: "", resume: "" };
const fields = [
  { field: "name", label: "Name", hint: "My agent", detail: null },
  { field: "start", label: "Start", hint: "my-agent chat", detail: null },
  {
    field: "message",
    label: "Start with a message",
    hint: "my-agent chat -- {message}",
    detail: "Optional. Your request takes the place of {message}, which stands alone.",
  },
  {
    field: "resume",
    label: "Resume",
    hint: "my-agent resume",
    detail: "Optional. Opens the agent's own list or its latest session.",
  },
] as const;

function optional(text: string): string | null {
  return text.trim() === "" ? null : text;
}

function AgentForm({
  first,
  onSaved,
  onCancel,
}: {
  first: Draft;
  onSaved: (agents: readonly CustomAgent[]) => void;
  onCancel: () => void;
}) {
  const baseId = useId();
  const [draft, setDraft] = useState(first);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ text: string; failed: boolean } | null>(null);
  const incomplete = draft.name.trim() === "" || draft.start.trim() === "";
  const save = async () => {
    if (saving || incomplete) return;
    setSaving(true);
    setSaid(null);
    const { id, name, start, message, resume } = draft;
    const result = await invoke("agents.save", {
      id,
      name,
      start,
      message: optional(message),
      resume: optional(resume),
    });
    setSaving(false);
    if (!result.ok) setSaid({ text: result.error.message, failed: true });
    else if (!result.value.saved) setSaid({ text: "Nothing was saved.", failed: false });
    else onSaved(result.value.agents);
  };
  const press = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (!saving) onCancel();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      void save();
    }
  };
  return (
    <div
      data-testid="custom-agent-form"
      role="group"
      aria-label={first.id === null ? "Add an agent" : `Edit ${visibleText(first.name)}`}
      onKeyDown={press}
      className="flex flex-col gap-3"
    >
      {fields.map(({ field, label, hint, detail }) => (
        <div key={field} className="flex flex-col gap-1">
          <label htmlFor={`${baseId}-${field}`} className="text-[13px] text-fg">
            {label}
          </label>
          <Input
            id={`${baseId}-${field}`}
            testId={`custom-agent-${field}`}
            className={field === "name" ? "w-full" : "w-full font-mono text-[12px]"}
            value={draft[field]}
            placeholder={hint}
            maxLength={
              field === "name" ? bridgeLimits.agentNameChars : bridgeLimits.agentCommandChars
            }
            autoFocus={field === "name"}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            readOnly={saving}
            aria-describedby={detail === null ? undefined : `${baseId}-${field}-detail`}
            onChange={(event) => {
              setDraft({ ...draft, [field]: event.target.value });
              setSaid(null);
            }}
          />
          {detail !== null && (
            <p id={`${baseId}-${field}-detail`} className={note}>
              {detail}
            </p>
          )}
        </div>
      ))}
      <p className={note}>
        Use a program&apos;s name or its full path, then its arguments. Quotes group words, and no
        shell reads them. Satellite shows you every command before it saves.
      </p>
      {said !== null && (
        <p
          role={said.failed ? "alert" : "status"}
          data-testid="custom-agent-said"
          className={`text-[12px] [overflow-wrap:anywhere] ${said.failed ? "text-danger" : "text-fg2"}`}
        >
          {visibleText(said.text)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          variant="ghost"
          size="small"
          disabled={saving}
          onClick={onCancel}
          testId="custom-agent-cancel"
        >
          Cancel
        </Button>
        <Button
          size="small"
          disabled={saving || incomplete}
          onClick={() => {
            void save();
          }}
          testId="custom-agent-save"
        >
          Save agent
        </Button>
      </div>
    </div>
  );
}

export function CustomAgents({ agents, onAgents }: CustomAgentsProps) {
  const root = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<CustomAgentId | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const focusAdd = () => {
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLElement>("[data-testid='custom-agent-add']")?.focus();
    });
  };
  const edit = (next: Draft) => {
    setRemoving(null);
    setFailure(null);
    setDraft(next);
  };
  const closeForm = () => {
    setDraft(null);
    focusAdd();
  };
  const remove = async (id: CustomAgentId) => {
    const result = await invoke("agents.remove", { id });
    setRemoving(null);
    focusAdd();
    if (result.ok) onAgents(result.value.agents);
    else setFailure(result.error.message);
  };
  return (
    <div ref={root} className="flex flex-col gap-3">
      <p className={note}>
        Claude Code, Codex and Grok Build are built in. Add your own agent and it runs its own
        interface in a session, with your rights. Satellite shows only whether it runs.
      </p>
      {draft === null && agents.length > 0 && (
        <ul className="flex flex-col gap-2">
          {agents.map((agent, index) => {
            const name = visibleText(agent.name);
            const testId = `custom-agent-${String(index + 1)}`;
            return (
              <li
                key={agent.id}
                data-testid={testId}
                className="flex min-h-9 items-center justify-between gap-4"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-[13px] text-fg">{name}</span>
                  <span className="truncate font-mono text-[12px] text-dim">
                    {visibleText(agent.start)}
                  </span>
                </div>
                {removing === agent.id ? (
                  <div className="flex flex-none items-center gap-2">
                    <Button
                      key="keep"
                      variant="ghost"
                      size="small"
                      autoFocus
                      label={`Keep ${name}`}
                      onClick={() => {
                        setRemoving(null);
                        focusAdd();
                      }}
                      testId={`${testId}-keep`}
                    >
                      Cancel
                    </Button>
                    <Button
                      key="confirm"
                      variant="danger"
                      size="small"
                      label={`Remove ${name} now`}
                      onClick={() => {
                        void remove(agent.id);
                      }}
                      testId={`${testId}-confirm`}
                    >
                      Remove now
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-none items-center gap-2">
                    <Button
                      key="edit"
                      variant="secondary"
                      size="small"
                      label={`Edit ${name}`}
                      onClick={() => {
                        edit({
                          ...agent,
                          message: agent.message ?? "",
                          resume: agent.resume ?? "",
                        });
                      }}
                      testId={`${testId}-edit`}
                    >
                      Edit
                    </Button>
                    <Button
                      key="remove"
                      variant="ghost"
                      size="small"
                      label={`Remove ${name}`}
                      onClick={() => {
                        setFailure(null);
                        setRemoving(agent.id);
                      }}
                      testId={`${testId}-remove`}
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {failure !== null && (
        <p role="alert" data-testid="custom-agent-failure" className="text-[12px] text-danger">
          {visibleText(failure)}
        </p>
      )}
      {draft === null ? (
        <div>
          <Button
            variant="secondary"
            size="small"
            disabled={agents.length >= bridgeLimits.customAgents}
            onClick={() => {
              edit(emptyDraft);
            }}
            testId="custom-agent-add"
          >
            Add an agent
          </Button>
        </div>
      ) : (
        <AgentForm
          first={draft}
          onSaved={(saved) => {
            onAgents(saved);
            closeForm();
          }}
          onCancel={closeForm}
        />
      )}
    </div>
  );
}

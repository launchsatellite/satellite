import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  bridgeLimits,
  firstMessage,
  type AgentKey,
  type BridgeResponse,
  type CreationStep,
  type ProjectView,
  type StartChoice,
  type StartView,
  type WorkspaceView,
} from "../../shared/bridge-contract.ts";
import { projectLabel, repeatedNames } from "../../shared/project-names.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { workspaceNameProblem } from "../../shared/workspace-name.ts";
import { choiceOf, requestProblem } from "../agents/agent-choices.ts";
import { useAgentChoices } from "../agents/agents-context.tsx";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { keyboardPlatform, matchesShortcut, shortcutLabel } from "../commands/shortcuts.ts";
import { AgentMenu } from "../sessions/agent-menu.tsx";
import { Button } from "../ui/button.tsx";
import { fieldLook, Input } from "../ui/input.tsx";
import { Select } from "../ui/select.tsx";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import { visibleLabel } from "../ui/visible-name.tsx";
import { Page } from "../window/page.tsx";
import type { Frame } from "../window/top-row.tsx";
import {
  defaultStart,
  forgetDraft,
  keepDraft,
  moveDraft,
  recallDraft,
  type RequestDraft,
} from "./request-drafts.ts";

type Prepared = BridgeResponse<"workspaces.prepare">;
type StepState = "pending" | "running" | "done" | "failed" | "undone";
type Phase =
  | { kind: "reading" }
  | { kind: "unavailable"; message: string }
  | { kind: "form"; prepared: Prepared }
  | { kind: "running"; prepared: Prepared; operationId: string; stopping: boolean }
  | { kind: "failed"; prepared: Prepared; message: string; stopped: boolean };
interface Asked {
  projectId: string;
  draft: RequestDraft;
  agent: AgentKey;
}
type Steps = Record<CreationStep, { state: StepState; detail: string | null }>;

interface NewWorkspacePageProps {
  projects: readonly ProjectView[];
  first: string;
  onBack: () => void;
  onShowAgents: (projectId: string) => void;
  start: ReactNode;
  onBusy: (busy: boolean) => void;
  agent: AgentKey;
  onCreated: (
    project: ProjectView,
    workspace: WorkspaceView,
    agent: AgentKey,
    request: string | undefined,
  ) => void;
  full: string | null;
  frame: Frame;
  edges: { left: number; right: number };
}

const stepOrder: readonly CreationStep[] = ["start", "branch", "worktree", "files", "save"];
const createKeys = { key: "Enter", ctrlAlone: true };
const undoneSteps: readonly CreationStep[] = ["branch", "worktree", "files"];
const startGone =
  "The starting point you chose isn't offered anymore, so this one starts from the default. Create it again to go on.";
const readout = "ml-auto font-pixel text-[12px] text-dim uppercase";
const pixels: Record<StepState, PixelState> = {
  pending: "idle",
  running: "working",
  done: "done",
  failed: "needs-you",
  undone: "idle",
};
const readouts: Record<StepState, string | null> = {
  pending: null,
  running: "Running",
  done: "✓",
  failed: "Failed",
  undone: "Undone",
};

function pendingSteps(): Steps {
  const entry: Steps[CreationStep] = { state: "pending", detail: null };
  return { start: entry, branch: entry, worktree: entry, files: entry, save: entry };
}

function settled(entry: Steps[CreationStep]): Steps[CreationStep] {
  return entry.state === "failed" ? { ...entry, state: "undone" } : entry;
}

function stepTitle(step: CreationStep, name: string): string {
  switch (step) {
    case "start":
      return "Find the starting point";
    case "branch":
      return `Make the branch ${name}`;
    case "worktree":
      return "Check out the worktree";
    case "files":
      return "Copy the files .worktreeinclude lists";
    case "save":
      return "Add the workspace to Satellite";
  }
}

function defaultLabel(start: StartView, project: string): string {
  if (start.kind === "remote") {
    return `Latest ${start.branch ?? "default branch"} from ${start.remote}`;
  }
  if (start.kind === "local" && start.branch !== null) {
    return `${start.branch}, where ${project} is now`;
  }
  return `The commit ${project} is on now`;
}

function otherStarts<T extends { ref: string }>(branches: readonly T[], start: StartView): T[] {
  if (start.kind !== "local" || start.branch === null) return [...branches];
  const current = `refs/heads/${start.branch}`;
  return branches.filter((branch) => branch.ref !== current);
}

function chosenStart(value: string): StartChoice {
  return value === defaultStart ? { kind: "default" } : { kind: "ref", ref: value };
}

function StepRows({ steps, name }: { steps: Steps; name: string }) {
  return (
    <ol
      data-testid="workspace-steps"
      aria-live="polite"
      aria-label="Steps"
      className="flex-none overflow-hidden rounded-[10px] border border-line"
    >
      {stepOrder.map((step) => {
        const { state, detail } = steps[step];
        const shown = readouts[state];
        const look =
          state === "running"
            ? "bg-side font-semibold text-fg"
            : state === "pending"
              ? "text-dim"
              : "text-fg";
        return (
          <li
            key={step}
            data-testid={`step-${step}`}
            className={`flex min-h-[42px] items-center gap-[10px] border-t border-line px-[14px] text-[13px] first:border-t-0 ${look}`}
          >
            <StatusPixel state={pixels[state]} />
            <span className="flex min-w-0 flex-col py-2">
              <span className="break-words">{stepTitle(step, name)}</span>
              {detail !== null && state !== "failed" && (
                <span className="text-[12px] font-normal break-words text-dim">
                  {visibleText(detail)}
                </span>
              )}
            </span>
            {shown === "✓" ? (
              <span className={readout}>
                <span aria-hidden="true">✓</span>
                <span className="sr-only">Done</span>
              </span>
            ) : (
              shown !== null && <span className={readout}>{shown}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function NewWorkspacePage({
  projects: known,
  first,
  onBack,
  onShowAgents,
  start: rowStart,
  onBusy,
  agent: lastAgent,
  onCreated,
  full,
  frame,
  edges,
}: NewWorkspacePageProps) {
  const requestId = useId();
  const nameId = useId();
  const problemId = useId();
  const requestProblemId = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const failure = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const stopping = useRef(false);
  const unsubscribe = useRef<(() => void) | undefined>(undefined);
  const [projectId, setProjectId] = useState(first);
  const [phase, setPhase] = useState<Phase>({ kind: "reading" });
  const [draft, setDraft] = useState(() => recallDraft(first));
  const [refusal, setRefusal] = useState<string | null>(null);
  const [steps, setSteps] = useState<Steps>(pendingSteps);
  const [reads, setReads] = useState(0);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [wasAvailable, setWasAvailable] = useState(true);
  const projects = known.filter(({ id, missing }) => missing === null || id === projectId);
  const repeated = repeatedNames(known);
  const project = projects.find((listed) => listed.id === projectId);
  const change = (changed: Partial<RequestDraft>) => {
    setDraft((current) => ({ ...current, ...changed }));
  };
  const chooseProject = (chosen: string) => {
    setAsked(null);
    setRefusal(null);
    setDraft(moveDraft(draft, recallDraft(chosen)).moved);
    setPhase({ kind: "reading" });
    setProjectId(chosen);
  };
  const next = projects[0] ?? known[0];
  if (project === undefined && next !== undefined && phase.kind !== "running") {
    chooseProject(next.id);
  }
  const available = project?.missing === null;
  if (available !== wasAvailable) {
    setWasAvailable(available);
    if (available && phase.kind === "unavailable") {
      setPhase({ kind: "reading" });
      setReads(reads + 1);
    }
  }
  const projectName = visibleText(project?.name ?? "");
  const platform = keyboardPlatform();
  const choices = useAgentChoices();
  const agent = choices.find((listed) => listed.agent === draft.agent)?.agent ?? lastAgent;
  const choice = choiceOf(choices, agent);
  const agentName = choice.name;

  useLayoutEffect(() => {
    if (box.current === null) return;
    box.current.setSelectionRange(box.current.value.length, box.current.value.length);
    box.current.scrollTop = box.current.scrollHeight;
  }, []);
  useEffect(() => {
    keepDraft(projectId, draft);
  }, [projectId, draft]);
  useEffect(
    () => () => {
      unsubscribe.current?.();
      onBusy(false);
    },
    [onBusy],
  );

  const failedDetail =
    stepOrder
      .map((step) => steps[step])
      .find((entry) => entry.state === "failed" && entry.detail !== null)?.detail ?? undefined;
  useLayoutEffect(() => {
    if (phase.kind === "failed") failure.current?.scrollIntoView({ block: "end" });
  }, [phase.kind, failedDetail]);
  useLayoutEffect(() => {
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, [phase.kind]);

  const prepared = phase.kind === "reading" || phase.kind === "unavailable" ? null : phase.prepared;
  const startView = prepared?.start;
  const starts =
    prepared === null || startView === undefined ? [] : otherStarts(prepared.branches, startView);
  const start = starts.some(({ ref }) => ref === draft.start) ? draft.start : defaultStart;
  const name = draft.name ?? prepared?.name ?? "";
  const { request } = draft;
  const trimmed = request.trim();
  const tooLong = trimmed.length > bridgeLimits.firstMessageChars;
  const wordy = trimmed === "" || firstMessage.safeParse(trimmed).success;
  const unsendable = wordy ? requestProblem(choice, trimmed) : null;
  const problem = workspaceNameProblem(name);
  const ready =
    project !== undefined &&
    available &&
    phase.kind === "form" &&
    problem === null &&
    wordy &&
    full === null &&
    phase.prepared.start.kind !== "empty";

  const create = (chosenAgent: AgentKey) => {
    if (!ready || submitting.current) return;
    if (chosenAgent !== agent) change({ agent: chosenAgent });
    if (requestProblem(choiceOf(choices, chosenAgent), trimmed) !== null) return;
    submitting.current = true;
    stopping.current = false;
    const operationId = crypto.randomUUID();
    const chosen = project;
    let reported = false;
    const started = new Set<CreationStep>();
    const undone = new Set<CreationStep>();
    setRefusal(null);
    setSteps(pendingSteps());
    setPhase({ kind: "running", prepared: phase.prepared, operationId, stopping: false });
    onBusy(true);
    unsubscribe.current = subscribe("workspaces.step", (event) => {
      if (event.operationId !== operationId) return;
      reported = true;
      if (event.state === "running") started.add(event.step);
      if (event.state === "undone") undone.add(event.step);
      setSteps((current) => {
        const before = current[event.step];
        const keepsFailure = before.state === "failed" && event.state === "undone";
        return {
          ...current,
          [event.step]: {
            state: keepsFailure ? "failed" : event.state,
            detail: event.detail ?? before.detail,
          },
        };
      });
    });
    void invoke("workspaces.create", {
      operationId,
      projectId: chosen.id,
      name,
      start: chosenStart(start),
    }).then((result) => {
      unsubscribe.current?.();
      unsubscribe.current = undefined;
      onBusy(false);
      if (result.ok) {
        forgetDraft(chosen.id);
        onCreated(
          chosen,
          result.value.workspace,
          chosenAgent,
          trimmed === "" ? undefined : trimmed,
        );
        return;
      }
      submitting.current = false;
      if (reported) {
        const stopped =
          stopping.current &&
          [...started].every((step) => !undoneSteps.includes(step) || undone.has(step));
        if (stopped) {
          setSteps((current) => ({
            start: settled(current.start),
            branch: settled(current.branch),
            worktree: settled(current.worktree),
            files: settled(current.files),
            save: settled(current.save),
          }));
        }
        setPhase({
          kind: "failed",
          prepared: phase.prepared,
          message: result.error.message,
          stopped,
        });
        return;
      }
      setRefusal(result.error.message);
      setPhase({ kind: "form", prepared: phase.prepared });
    });
  };

  const asking = asked?.projectId === projectId && asked.draft === draft && asked.agent === agent;
  const answerPress = useEffectEvent(() => {
    setAsked(null);
    if (!asking) return;
    if (start === draft.start) create(agent);
    else setRefusal(startGone);
  });
  useEffect(() => {
    let current = true;
    void invoke("workspaces.prepare", { projectId }).then((result) => {
      if (!current) return;
      if (!result.ok) {
        setPhase({ kind: "unavailable", message: result.error.message });
        setAsked(null);
        return;
      }
      flushSync(() => {
        setPhase({ kind: "form", prepared: result.value });
      });
      answerPress();
    });
    return () => {
      current = false;
    };
  }, [projectId, reads]);

  const stopCreation = () => {
    if (phase.kind !== "running" || phase.stopping) return;
    stopping.current = true;
    setPhase({ ...phase, stopping: true });
    void invoke("workspaces.cancel", { operationId: phase.operationId, projectId });
  };

  const press = (event: KeyboardEvent<HTMLElement>) => {
    if (!matchesShortcut(event.nativeEvent, createKeys, platform)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (phase.kind !== "reading") create(agent);
    else if (wordy && unsendable === null && full === null) setAsked({ projectId, draft, agent });
  };

  const locked = phase.kind !== "form";
  const shownProblem =
    refusal ?? (phase.kind === "reading" || phase.kind === "unavailable" ? null : problem);
  const shownRequestProblem = wordy
    ? unsendable
    : tooLong
      ? `This request has ${String(trimmed.length)} characters and a request holds up to ${String(bridgeLimits.firstMessageChars)}. Shorten it, or give ${agentName} the rest once it runs.`
      : `Write a few words for ${agentName}, or leave the box empty to start a blank session.`;
  const blocked = shownProblem ?? full;
  const nameNoted = blocked !== null || shownRequestProblem === null;
  const action =
    phase.kind === "running" ? (
      <Button
        key="stop"
        variant="ghost"
        disabled={phase.stopping}
        onClick={stopCreation}
        testId="cancel-creation"
      >
        Cancel
      </Button>
    ) : phase.kind === "failed" ? (
      <Button
        onClick={() => {
          setPhase({ kind: "form", prepared: phase.prepared });
        }}
        testId="try-again-workspace"
      >
        Try again
      </Button>
    ) : (
      <span className="inline-flex items-center gap-0.5">
        <Button
          onClick={() => {
            create(agent);
          }}
          disabled={!ready || unsendable !== null}
          shortcut={shortcutLabel({ key: "↵", ctrlAlone: true }, platform)}
          testId="create-workspace"
        >
          Create and start {agentName}
        </Button>
        <AgentMenu
          label="Create and start another agent"
          testId="create-menu"
          agent={agent}
          disabled={!ready}
          onAgent={create}
        />
      </span>
    );
  const pickers = (
    <div className="grid min-h-[45px] grid-cols-1 gap-2 @md:grid-cols-3 border-t border-line bg-side p-2">
      <Select
        label="Project"
        testId="workspace-repo"
        value={projectId}
        disabled={phase.kind === "running"}
        onChange={(chosen) => {
          keepDraft(projectId, moveDraft(draft, recallDraft(chosen)).left);
          chooseProject(chosen);
        }}
        options={projects.map((listed) => ({
          value: listed.id,
          label: visibleLabel(projectLabel(listed, repeated)),
        }))}
        className="h-7 w-full min-w-0 bg-bg"
      />
      {prepared !== null && startView !== undefined && startView.kind !== "empty" && (
        <Select
          label="Start from"
          testId="workspace-start"
          value={start}
          disabled={locked}
          onChange={(chosen) => {
            change({ start: chosen });
            setRefusal(null);
          }}
          className="h-7 w-full min-w-0 bg-bg"
          options={[
            {
              value: defaultStart,
              label: visibleLabel(defaultLabel(startView, project?.name ?? "")),
            },
            ...starts.map((branch) => ({
              value: branch.ref,
              label: visibleLabel(branch.label),
            })),
          ]}
        />
      )}
      {prepared !== null && (
        <Input
          id={nameId}
          aria-label="Workspace name"
          testId="workspace-name"
          className="h-7 w-full min-w-0 bg-bg font-mono"
          value={name}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          disabled={locked}
          aria-invalid={shownProblem !== null}
          aria-describedby={nameNoted ? problemId : undefined}
          onChange={(event) => {
            change({ name: event.target.value });
            setRefusal(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              create(agent);
            }
          }}
        />
      )}
    </div>
  );

  const below = (
    <>
      {shownRequestProblem !== null && (
        <p
          id={requestProblemId}
          data-testid="workspace-request-problem"
          role={tooLong ? "alert" : undefined}
          className="text-center text-[12px] text-danger"
        >
          {visibleText(shownRequestProblem)}
        </p>
      )}
      {nameNoted && (
        <p
          key={refusal ?? "typed"}
          id={problemId}
          data-testid="workspace-name-problem"
          role={refusal === null ? undefined : "alert"}
          className={`text-center text-[12px] ${blocked === null ? "text-dim" : "text-danger"}`}
        >
          {visibleText(
            blocked ??
              `The branch takes the name too. ${agentName} starts in it${trimmed === "" ? "" : " with your words as its first message"}.`,
          )}
        </p>
      )}
      {phase.kind === "reading" && (
        <p
          role="status"
          data-testid="workspace-reading"
          className="text-center text-[12px] break-words text-dim"
        >
          {asking
            ? `Creating the workspace as soon as ${projectName} is read…`
            : `Reading ${projectName}…`}
        </p>
      )}
      {phase.kind === "unavailable" && (
        <p
          role="alert"
          data-testid="workspace-failure"
          className="text-center text-[13px] break-words text-danger"
        >
          {visibleText(phase.message)}
        </p>
      )}
      {startView?.kind === "empty" && (
        <p
          data-testid="workspace-start-note"
          className="text-center text-[13px] break-words text-fg2"
        >
          {projectName} has no commits yet. Make a first commit, then make a workspace.
        </p>
      )}
      {phase.kind === "form" && (
        <p data-testid="workspace-hooks-note" className="text-center text-[12px] text-dim">
          Git runs the repository&apos;s own checkout hooks and filters, as it does in your
          terminal.
        </p>
      )}
      {(phase.kind === "running" || phase.kind === "failed") && (
        <StepRows steps={steps} name={name} />
      )}
      {phase.kind === "failed" && (
        <div ref={failure} className="flex flex-col gap-[6px]">
          <p
            role={phase.stopped ? "status" : "alert"}
            data-testid="workspace-failure"
            className={`text-[13px] ${phase.stopped ? "text-fg2" : "text-danger"}`}
          >
            {visibleText(phase.message)}
          </p>
          {failedDetail !== undefined && (
            <pre
              data-testid="workspace-failure-output"
              aria-label="What git said"
              className="max-h-[120px] overflow-y-auto rounded-[8px] bg-side px-[10px] py-2 font-mono text-[12px] break-words whitespace-pre-wrap text-fg2"
            >
              {failedDetail}
            </pre>
          )}
        </div>
      )}
    </>
  );

  return (
    <Page
      parent={
        project && {
          name: project.name,
          onOpen:
            phase.kind === "running"
              ? undefined
              : () => {
                  onShowAgents(project.id);
                },
        }
      }
      here="New workspace"
      title={`What should ${agentName} do`}
      lead={`A fresh worktree and branch in ${projectName}, with its own ${agentName} session.`}
      testId="new-workspace-page"
      onBack={phase.kind === "running" ? undefined : onBack}
      frame={frame}
      edges={edges}
      focusFirst="textarea"
      below={below}
      start={rowStart}
    >
      <div
        onKeyDown={press}
        className="@container flex flex-col overflow-hidden rounded-[10px] border border-ctl bg-bg has-[textarea:focus]:border-accent has-[textarea:focus]:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_22%,transparent)]"
      >
        <label htmlFor={requestId} className="sr-only">
          Request for {agentName}
        </label>
        <textarea
          ref={box}
          id={requestId}
          data-testid="workspace-request"
          value={request}
          disabled={phase.kind === "running"}
          rows={4}
          placeholder="Describe the change, or leave it empty to start a blank session"
          aria-invalid={shownRequestProblem !== null}
          aria-describedby={shownRequestProblem === null ? undefined : requestProblemId}
          onChange={(event) => {
            change({ request: event.target.value });
          }}
          className={`${fieldLook} field-sizing-content h-auto max-h-[240px] min-h-[108px] resize-none rounded-none border-0 bg-transparent px-4 py-3 text-[14px] leading-[21px]`}
        />
        <div className="flex justify-end px-2 pb-2">{action}</div>
        {pickers}
      </div>
    </Page>
  );
}

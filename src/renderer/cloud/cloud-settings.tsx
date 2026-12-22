import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import type { BridgeResult, CloudCopyView } from "../../shared/bridge-contract.ts";
import { variableChars, type CloudNetwork, type CopyVariable } from "../../shared/cloud-choices.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { SignInTerminal } from "../profiles/sign-in-terminal.tsx";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { focusOnLeave } from "../ui/focus-on-leave.ts";
import { Segmented } from "../ui/segmented.tsx";
import { useSharedNow } from "../ui/shared-now.ts";
import type { Notify } from "../ui/toast.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { CloudCard, Row } from "./cloud-card.tsx";
import {
  copyActs,
  deletionSentence,
  hostProblem,
  isDeleted,
  isOpen,
  quietNames,
  quietTimes,
  setupProblem,
  variableProblem,
  waitingWords,
  type CopyAct,
} from "./cloud-words.ts";

type Tuning = Partial<Pick<CloudCopyView, "quiet" | "keep" | "network">>;
type Answer = Promise<BridgeResult<unknown>>;
type SaveAnswer = Promise<BridgeResult<{ unread?: true }>>;
type Save<T> = (value: T, from: CloudCopyView) => Promise<boolean>;
export interface CloudSettingsProps {
  copy: CloudCopyView;
  pro: boolean;
  onAct: (act: CopyAct) => void;
  onTune: (tuning: Tuning, from: CloudCopyView) => Answer;
  onSetup: (command: string, from: CloudCopyView) => SaveAnswer;
  onVariables: (variables: CopyVariable[], from: CloudCopyView) => SaveAnswer;
  onAskLink: (address: string) => void;
  onCopyCode?: ((printed: string) => void) | undefined;
  notify: Notify;
}

const plainField = {
  spellCheck: false,
  autoComplete: "off",
  autoCapitalize: "off",
} as const;
const stillSaving = "Satellite is still working on this copy. Try again in a moment.";
const savedUnread = "Saved. Satellite couldn't read the copy back yet.";
const setupStates = {
  none: "",
  running: "Running now. ",
  done: "",
  failed: "The last run failed. ",
} as const;

function isUnread(value: unknown): boolean {
  return typeof value === "object" && value !== null && "unread" in value;
}

function onEnter(run: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    run();
  };
}

function Under({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 px-4 pb-3">{children}</div>;
}

function Listed({
  name,
  value,
  removeLabel,
  testId,
  disabled,
  onRemove,
}: {
  name: string;
  value?: string;
  removeLabel: string;
  testId: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <li
      data-testid={testId}
      className="flex min-h-9 items-center gap-3 border-t border-line px-4 py-1 font-mono text-[12px]"
    >
      <span className="min-w-0 flex-1 break-all text-fg select-text">
        <VisibleName text={name} />
      </span>
      {value !== undefined && (
        <span className="max-w-[50%] min-w-0 break-all text-dim select-text">
          <VisibleName text={value} />
        </span>
      )}
      <Button
        variant="ghost"
        size="small"
        icon="close"
        label={removeLabel}
        tooltip={removeLabel}
        disabled={disabled}
        testId={`${testId}-remove`}
        onClick={onRemove}
      />
    </li>
  );
}

function Problem({ id, text }: { id: string; text: string | null }) {
  return (
    <p id={id} role="alert" className="text-[12px] break-words text-danger empty:hidden">
      {text}
    </p>
  );
}

function SetupCommand({
  copy,
  setup,
  busy,
  onRun,
}: {
  copy: CloudCopyView;
  setup: NonNullable<CloudCopyView["setup"]>;
  busy: boolean;
  onRun: Save<string>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [from, setFrom] = useState<CloudCopyView | null>(null);
  const changed = draft !== null && draft !== setup.command;
  const command = changed ? draft : setup.command;
  const hides = visibleText(command) !== command;
  const problemId = useId();
  const problem = setupProblem(command);
  const idle =
    busy || problem !== null || setup.state === "running" || (command === "" && !changed);
  const run = () => {
    if (idle) return;
    void onRun(command, changed ? (from ?? copy) : copy).then((saved) => {
      if (saved) setDraft(null);
      setFrom(null);
    });
  };
  return (
    <>
      <Row
        testId="cloud-setup"
        name="Setup command"
        detail={`${setupStates[setup.state]}Runs once when the copy is made. Files stay through sleep, so it runs on wake only if sleep cut it short.`}
      >
        <Button
          variant="secondary"
          size="small"
          testId="cloud-setup-run"
          disabled={idle}
          onClick={run}
        >
          {!changed ? "Run again" : command === "" ? "Clear" : "Save and run"}
        </Button>
      </Row>
      <Under>
        <Input
          {...plainField}
          testId="cloud-setup-command"
          aria-label="Setup command"
          className="w-full font-mono"
          value={command}
          aria-invalid={problem !== null}
          aria-describedby={problemId}
          readOnly={busy}
          onKeyDown={(event) => {
            if (event.key === "Escape" && changed && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              setDraft(null);
              setFrom(null);
              return;
            }
            onEnter(run)(event);
          }}
          onChange={(event) => {
            if (!changed) setFrom(copy);
            setDraft(event.target.value);
          }}
        />
        <Problem id={problemId} text={problem} />
        {hides && (
          <p
            data-testid="cloud-setup-revealed"
            className="font-mono text-[12px] break-all text-dim select-text"
          >
            <VisibleName text={command} />
          </p>
        )}
      </Under>
    </>
  );
}

function Variables({
  copy,
  variables,
  busy,
  onSave,
}: {
  copy: CloudCopyView;
  variables: readonly CopyVariable[];
  busy: boolean;
  onSave: Save<CopyVariable[]>;
}) {
  const problemId = useId();
  const [draft, setDraft] = useState<CopyVariable | null>(null);
  const [from, setFrom] = useState<CloudCopyView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => {
    setDraft(null);
    setFrom(null);
    setProblem(null);
  };
  const add = () => {
    if (draft === null) return;
    const wrong = busy ? stillSaving : variableProblem(draft, variables);
    setProblem(wrong);
    if (wrong !== null) return;
    const next = [...variables.filter(({ name }) => name !== draft.name), draft];
    void onSave(next, from ?? copy).then((saved) => {
      if (saved) close();
      else setFrom(null);
    });
  };
  return (
    <>
      <Row
        testId="cloud-variables"
        name="Variables"
        detail="Passed to the setup command and to every session that starts from now on. Sessions that run keep theirs. Agents can read them, so keep real secrets out."
      >
        {draft === null && (
          <Button
            variant="secondary"
            size="small"
            testId="cloud-variable-add"
            disabled={busy}
            onClick={() => {
              setDraft({ name: "", value: "" });
              setFrom(copy);
            }}
          >
            Add
          </Button>
        )}
      </Row>
      {draft !== null && (
        <Under>
          <div
            className="flex flex-wrap items-center gap-2"
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              close();
            }}
          >
            <Input
              {...plainField}
              testId="cloud-variable-name"
              aria-label="Name"
              aria-describedby={problemId}
              placeholder="LOG_LEVEL"
              autoFocus
              className="min-w-[140px] flex-1 font-mono"
              value={draft.name}
              maxLength={100}
              readOnly={busy}
              onKeyDown={onEnter(add)}
              onChange={(event) => {
                setDraft({ ...draft, name: event.target.value });
              }}
            />
            <Input
              {...plainField}
              testId="cloud-variable-value"
              aria-label="Value"
              placeholder="debug"
              className="min-w-[140px] flex-1 font-mono"
              value={draft.value}
              maxLength={variableChars}
              readOnly={busy}
              onKeyDown={onEnter(add)}
              onChange={(event) => {
                setDraft({ ...draft, value: event.target.value });
              }}
            />
            <Button variant="ghost" size="small" testId="cloud-variable-cancel" onClick={close}>
              Cancel
            </Button>
            <Button size="small" testId="cloud-variable-save" disabled={busy} onClick={add}>
              Save
            </Button>
          </div>
          <Problem id={problemId} text={problem} />
        </Under>
      )}
      {variables.length > 0 && (
        <ul aria-label="Variables">
          {variables.map(({ name, value }) => (
            <Listed
              key={name}
              name={name}
              value={value}
              removeLabel={`Remove ${name}`}
              testId={`cloud-variable-${name}`}
              disabled={busy || draft !== null}
              onRemove={() => {
                void onSave(
                  variables.filter((one) => one.name !== name),
                  copy,
                );
              }}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function Github({
  copy,
  onAskLink,
  onCopyCode,
  notify,
}: Pick<CloudSettingsProps, "copy" | "onAskLink" | "onCopyCode" | "notify">) {
  const [open, setOpen] = useState(false);
  const { github } = copy;
  return (
    <>
      <Row
        testId="cloud-copy-account"
        pixel={github === null ? "idle" : "done"}
        name="GitHub"
        detail={
          github === null ? (
            "Not signed in"
          ) : github.account === null ? (
            "Signed in through gh"
          ) : (
            <>
              Signed in through gh as <VisibleName text={github.account} />
            </>
          )
        }
      >
        {!open && (
          <Button
            variant="secondary"
            size="small"
            testId="cloud-copy-github"
            onClick={() => {
              setOpen(true);
            }}
          >
            {github === null ? "Sign in" : "Change"}
          </Button>
        )}
      </Row>
      {open && (
        <Under>
          <p className="text-[12px] text-dim">
            Git in the copy uses the account you sign in with. New commits carry its name, unless
            you set an email of your own there.
          </p>
          <SignInTerminal
            signIn={{ program: "cloud-github", copy: copy.id }}
            onDone={() => undefined}
            onClose={() => {
              setOpen(false);
            }}
            onAskLink={onAskLink}
            onCopyCode={onCopyCode}
            notify={notify}
          />
        </Under>
      )}
    </>
  );
}

function Network({
  copy,
  network,
  opened,
  locked,
  onChange,
}: {
  copy: CloudCopyView;
  network: CloudNetwork;
  opened: boolean;
  locked: boolean;
  onChange: Save<CloudNetwork>;
}) {
  const problemId = useId();
  const [draft, setDraft] = useState("");
  const [from, setFrom] = useState<CloudCopyView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const hosts = network.kind === "listed" ? network.hosts : [];
  const own = (next: CloudNetwork) =>
    onChange(next, copy).then((saved) => {
      if (saved) setFrom(null);
    });
  const add = () => {
    const host = draft.trim().toLowerCase();
    if (host === "") return;
    const wrong = locked ? stillSaving : hostProblem(host, hosts);
    setProblem(wrong);
    if (wrong !== null) return;
    void onChange({ kind: "listed", hosts: [...hosts, host] }, from ?? copy).then((saved) => {
      if (saved) setDraft("");
      setFrom(null);
    });
  };
  return (
    <>
      <Row
        testId="cloud-network"
        name="Network"
        detail="Only listed reaches your agents, GitHub, the npm and Python registries and the hosts you add. Anywhere lets whatever runs in the copy send your code and its sign-ins to any address."
      >
        <Segmented
          label="Network"
          value={network.kind}
          locked={locked}
          onChange={(kind) => {
            setProblem(null);
            void own(kind === "anywhere" ? { kind } : { kind, hosts: [] });
          }}
          options={[
            { value: "listed", label: "Only listed", testId: "cloud-network-listed" },
            { value: "anywhere", label: "Anywhere", testId: "cloud-network-anywhere" },
          ]}
        />
      </Row>
      {opened && (
        <Under>
          <p data-testid="cloud-network-opened" className="text-[12px] break-words text-fg2">
            You chose Only listed, but Vercel reports a network Satellite reads as Anywhere. Choose
            Only listed to put it back, then add your own hosts again.
          </p>
        </Under>
      )}
      {network.kind === "listed" && (
        <>
          <Under>
            <div className="flex items-center gap-2">
              <Input
                {...plainField}
                testId="cloud-host"
                aria-label="Host to add"
                aria-describedby={problemId}
                placeholder="docs.acme.dev"
                className="min-w-0 flex-1 font-mono"
                value={draft}
                maxLength={253}
                readOnly={locked}
                onKeyDown={onEnter(add)}
                onChange={(event) => {
                  if (draft.trim() === "") setFrom(copy);
                  setDraft(event.target.value);
                }}
              />
              <Button
                variant="secondary"
                size="small"
                testId="cloud-host-add"
                disabled={locked || draft.trim() === ""}
                onClick={add}
              >
                Add host
              </Button>
            </div>
            <Problem id={problemId} text={problem} />
          </Under>
          {hosts.length > 0 && (
            <ul aria-label="Added hosts">
              {hosts.map((host) => (
                <Listed
                  key={host}
                  name={host}
                  removeLabel={`Remove ${host}`}
                  testId={`cloud-host-${host}`}
                  disabled={locked}
                  onRemove={() => {
                    void own({ kind: "listed", hosts: hosts.filter((one) => one !== host) });
                  }}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function Held({
  copy,
  busy,
  onWake,
  onSetup,
  onVariables,
  onAskLink,
  onCopyCode,
  notify,
}: Pick<CloudSettingsProps, "onAskLink" | "onCopyCode" | "notify"> & {
  copy: CloudCopyView;
  busy: boolean;
  onWake: (() => void) | undefined;
  onSetup: Save<string>;
  onVariables: Save<CopyVariable[]>;
}) {
  const now = useSharedNow();
  if (!isOpen(copy) || copy.setup === null || copy.variables === null) {
    return (
      <Row
        testId="cloud-held"
        name="Setup command, variables and GitHub"
        detail={
          onWake === undefined
            ? waitingWords(copy, now).text
            : "They're kept in the copy, so wake it to see or change them."
        }
      >
        {onWake !== undefined && (
          <Button variant="secondary" size="small" testId="cloud-held-wake" onClick={onWake}>
            Wake
          </Button>
        )}
      </Row>
    );
  }
  return (
    <>
      <SetupCommand copy={copy} setup={copy.setup} busy={busy} onRun={onSetup} />
      <Variables copy={copy} variables={copy.variables} busy={busy} onSave={onVariables} />
      <Github copy={copy} onAskLink={onAskLink} onCopyCode={onCopyCode} notify={notify} />
    </>
  );
}

export function CloudSettings({
  copy,
  pro,
  onAct,
  onTune,
  onSetup,
  onVariables,
  onAskLink,
  onCopyCode,
  notify,
}: CloudSettingsProps) {
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<Tuning | null>(null);
  const { quiet, keep, network } = { ...copy, ...asked };
  const isDeckCopy = copy.repository === null;
  const asleep = copy.state === "asleep";
  const wakesToKeep = asleep || (asked?.keep !== undefined && copy.state === "waking");
  const locked = busy || !(asleep || copy.state === "on");
  const now = useSharedNow();
  const deletion = deletionSentence(copy, now);
  const deleted = isDeleted(copy);
  const acts = copyActs(copy);
  const run = (act: CopyAct["act"]) => {
    const found = acts.find((one) => one.act === act);
    return (
      found &&
      (() => {
        onAct(found);
      })
    );
  };
  const resize = run("resize");
  const remove = run("remove");
  const saved = async (answer: SaveAnswer | Answer): Promise<boolean> => {
    setBusy(true);
    const result = await answer;
    setBusy(false);
    setAsked(null);
    if (!result.ok) notify(result.error.message, "error");
    else if (isUnread(result.value)) notify(savedUnread, "info");
    return result.ok;
  };
  const tune = (change: Tuning, from = copy): Promise<boolean> => {
    setAsked(change);
    return saved(onTune(change, from));
  };
  return (
    <section
      id="project-cloud"
      aria-label="Cloud"
      data-testid="project-cloud"
      className="flex scroll-mt-6 flex-col gap-4"
    >
      {!isDeckCopy && (
        <h3
          id="project-cloud-title"
          tabIndex={-1}
          className="font-display text-[15px] leading-5 font-bold tracking-[-0.02em] outline-none"
        >
          Cloud
        </h3>
      )}
      {!isDeckCopy && deletion !== null && (
        <div ref={focusOnLeave(() => document.getElementById("project-cloud-title"))}>
          <CloudCard name={deleted ? "Deleted" : "Deleted soon"} testId="cloud-deletion">
            <Row name={deleted ? "Its files are gone" : "Nobody used this copy"} detail={deletion}>
              {!deleted && (
                <>
                  <Button
                    variant="secondary"
                    size="small"
                    testId="cloud-deletion-wake"
                    disabled={busy}
                    onClick={() => {
                      run("wake")?.();
                    }}
                  >
                    Wake
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    testId="cloud-deletion-keep"
                    disabled={busy}
                    onClick={() => {
                      void tune({ keep: true });
                    }}
                  >
                    Keep
                  </Button>
                </>
              )}
            </Row>
          </CloudCard>
        </div>
      )}
      {!deleted && (
        <>
          <CloudCard name="Machine" testId="cloud-machine">
            {!isDeckCopy && (
              <Row
                testId="cloud-copy-size"
                name="Size"
                detail={`${String(copy.size * 2)} GB of memory with ${String(copy.size)} vCPU`}
              >
                <Button
                  variant="secondary"
                  size="small"
                  testId="cloud-copy-resize"
                  disabled={busy || resize === undefined}
                  onClick={() => {
                    resize?.();
                  }}
                >
                  Change size…
                </Button>
              </Row>
            )}
            <Row
              testId="cloud-copy-quiet"
              name="Sleep when quiet for"
              detail="Quiet means no agent at work and nothing printed"
            >
              <Segmented
                label="Sleep when quiet for"
                value={quiet}
                locked={locked}
                onChange={(next) => {
                  void tune({ quiet: next });
                }}
                options={quietTimes
                  .filter((value) => pro || value !== "2h" || quiet === "2h")
                  .map((value) => ({
                    value,
                    label: quietNames[value],
                    testId: `cloud-copy-quiet-${value}`,
                  }))}
              />
            </Row>
            <Row
              testId="cloud-copy-keep"
              name="When unused for 30 days"
              detail={`Delete ends it with its files and sign-ins, after a week of warning. Keep holds them until you remove it.${wakesToKeep ? " Changing this wakes the copy for a moment, so Vercel saves its files that way." : ""}`}
            >
              <Segmented
                label="When unused for 30 days"
                value={keep ? "keep" : "delete"}
                locked={locked}
                onChange={(next) => {
                  void tune({ keep: next === "keep" });
                }}
                options={[
                  { value: "delete", label: "Delete", testId: "cloud-copy-delete" },
                  { value: "keep", label: "Keep", testId: "cloud-copy-kept" },
                ]}
              />
            </Row>
          </CloudCard>
          {!isDeckCopy && (
            <CloudCard name="In the copy" testId="cloud-in-copy">
              <Held
                copy={copy}
                busy={busy}
                onWake={run("wake")}
                onSetup={(command, from) => saved(onSetup(command, from))}
                onVariables={(variables, from) => saved(onVariables(variables, from))}
                onAskLink={onAskLink}
                onCopyCode={onCopyCode}
                notify={notify}
              />
            </CloudCard>
          )}
          <CloudCard name="Reach" testId="cloud-reach">
            <Network
              copy={copy}
              network={network}
              opened={asked?.network === undefined && copy.confined && network.kind === "anywhere"}
              locked={locked}
              onChange={(next, from) => tune({ network: next }, from)}
            />
          </CloudCard>
        </>
      )}
      {!isDeckCopy && (
        <CloudCard name="Remove" testId="cloud-remove-card">
          <Row
            name="Remove the cloud copy"
            detail="Deletes its files and the sign-ins stored in it from Vercel. It asks first."
          >
            <Button
              variant="danger"
              size="small"
              testId="cloud-copy-remove"
              disabled={busy || remove === undefined}
              onClick={() => {
                remove?.();
              }}
            >
              Remove…
            </Button>
          </Row>
        </CloudCard>
      )}
    </section>
  );
}

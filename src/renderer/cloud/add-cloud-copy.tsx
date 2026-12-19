import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  agentId,
  cloudSize,
  cloudStep,
  type AgentId,
  type CloudCopyView,
  type CloudView,
  type ProjectView,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { choiceOf } from "../agents/agent-choices.ts";
import { useAgentChoices } from "../agents/agents-context.tsx";
import { invoke } from "../bridge/bridge-client.ts";
import { keyboardPlatform, matchesShortcut, shortcutLabel } from "../commands/shortcuts.ts";
import { SignInTerminal } from "../profiles/sign-in-terminal.tsx";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { Select } from "../ui/select.tsx";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { Page } from "../window/page.tsx";
import type { Notify } from "../ui/toast.tsx";
import type { Frame } from "../window/top-row.tsx";

interface Draft {
  agent: AgentId | null;
  size: (typeof sizes)[number];
  quiet: (typeof quiets)[number];
  setup: string;
}
interface AddCloudCopyProps {
  project: ProjectView;
  cloud: CloudView;
  onBack: () => void;
  onSettings: () => void;
  onShowAgents: (projectId: string) => void;
  onAskLink: (address: string) => void;
  notify: Notify;
  start: ReactNode;
  frame: Frame;
  edges: { left: number; right: number };
}
type Repository =
  | { kind: "reading" }
  | { kind: "none" }
  | { kind: "unread"; message: string }
  | { kind: "known"; name: string };

const addKeys = { key: "Enter", ctrlAlone: true };
const steps = cloudStep.exclude(["failed"]).options;
const sizes = ["2", "4", "8"] as const;
const quiets = ["15m", "30m", "2h"] as const;
const quietNames = { "15m": "15 minutes", "30m": "30 minutes", "2h": "2 hours" } as const;
const note = "text-[12px] text-dim";

function isPro(cloud: CloudView): boolean {
  const plan = cloud.account.state === "connected" ? cloud.account.team?.plan : undefined;
  return plan === "pro" || plan === "enterprise";
}

const emptyDraft: Draft = { agent: null, size: "4", quiet: "30m", setup: "" };
const stateSentences: Partial<Record<CloudCopyView["state"], string>> = {
  asleep: "This project has a cloud copy, and it is asleep. Its files are kept.",
  stopping: "This project has a cloud copy, and it is going to sleep.",
  waking: "This project has a cloud copy, and it is waking up.",
  on: "This project has a cloud copy, and it is on.",
  removing: "This project's cloud copy is being removed.",
  failed: "This project's cloud copy stopped with an error on Vercel.",
};

function unreadPart({ account, base, web }: CloudView): string | null {
  for (const part of [account, base, web]) {
    if (part.state === "reading") return "Reading your cloud";
    if (part.state === "unread") return visibleText(part.problem);
  }
  return null;
}

function missingPart(cloud: CloudView): string | null {
  if (cloud.account.state !== "connected") return "Connect Vercel first, in Settings, Cloud.";
  if (cloud.base.state !== "ready") return "Set up the base sandbox first, in Settings, Cloud.";
  if (cloud.web.state !== "ready" || !cloud.web.guarded) {
    return "Deploy the web app first, in Settings, Cloud. It keeps a working copy on while this computer is off.";
  }
  return null;
}

export function copyFor(cloud: CloudView, repository: string): CloudCopyView | undefined {
  const name = repository.toLowerCase();
  return cloud.copies.list.find((copy) => copy.repository.toLowerCase() === name);
}

function stepName(step: (typeof steps)[number], copy: CloudCopyView): string {
  switch (step) {
    case "start":
      return "Start from your base sandbox";
    case "github":
      return "Sign in to GitHub, once for this copy";
    case "clone":
      return `Clone ${copy.repository}`;
    case "setup":
      return "Run the setup command, if you gave one";
    case "ready":
      return "Ready for its agent";
  }
}

function CopySteps({ copy }: { copy: CloudCopyView }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) list.current?.focus();
  }, []);
  const at = copy.step === null || copy.step === "failed" ? -1 : steps.indexOf(copy.step);
  const pixel = (index: number): PixelState => {
    if (index < at || copy.step === "ready") return "done";
    if (index > at) return "idle";
    if (copy.state === "failed") return "needs-you";
    return steps[index] === "github" ? "needs-you" : "working";
  };
  return (
    <ol
      ref={list}
      tabIndex={-1}
      data-testid="cloud-copy-steps"
      aria-live="polite"
      aria-label="Steps"
      className="overflow-hidden rounded-[10px] border border-line outline-none"
    >
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={index === at ? "step" : undefined}
          className={`flex min-h-[42px] items-center gap-[10px] border-t border-line px-[14px] text-[13px] first:border-t-0 ${index === at ? "bg-side font-semibold text-fg" : index > at ? "text-dim" : "text-fg"}`}
        >
          <StatusPixel state={pixel(index)} />
          <span className="min-w-0 py-2 break-words">
            <VisibleName text={stepName(step, copy)} />
          </span>
          {(index < at || copy.step === "ready") && <span className="sr-only">Done</span>}
        </li>
      ))}
    </ol>
  );
}

function GithubSignIn({
  copy,
  onAskLink,
  notify,
}: {
  copy: string;
  onAskLink: (address: string) => void;
  notify: Notify;
}) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className={note}>
          Opens GitHub&apos;s own sign-in in the copy, and the sign-in is kept in that sandbox.
        </p>
        <Button
          testId="cloud-copy-github"
          onClick={() => {
            setOpen(true);
          }}
        >
          Sign in to GitHub
        </Button>
      </div>
    );
  }
  return (
    <SignInTerminal
      key={copy}
      signIn={{ program: "cloud-github", copy }}
      onDone={() => undefined}
      onClose={() => {
        setOpen(false);
      }}
      onAskLink={onAskLink}
      notify={notify}
    />
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-[13px] font-semibold text-fg">{label}</p>
      {children}
      {hint !== undefined && <p className={note}>{hint}</p>}
    </div>
  );
}

function CopyForm({
  cloud,
  repository,
  draft,
  onDraft,
  onAsked,
}: {
  cloud: CloudView;
  repository: string;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onAsked: () => void;
}) {
  const setupId = useId();
  const choices = useAgentChoices();
  const installed = agentId.options.filter(
    (agent) => cloud.base.state === "ready" && cloud.base.agents[agent] !== null,
  );
  const { size, quiet, setup } = draft;
  const agent = draft.agent ?? installed[0] ?? "claude";
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pro = isPro(cloud);
  const platform = keyboardPlatform();
  const add = () => {
    if (busy || !installed.includes(agent)) return;
    setBusy(true);
    onAsked();
    setProblem(null);
    const asked = { repository, agent, size: cloudSize.parse(Number(size)), quiet, setup };
    void invoke("cloud.add", asked).then((answer) => {
      setBusy(false);
      if (!answer.ok) setProblem(answer.error.message);
    });
  };
  const press = (event: KeyboardEvent<HTMLElement>) => {
    if (!matchesShortcut(event.nativeEvent, addKeys, platform)) return;
    event.preventDefault();
    add();
  };
  return (
    <div className="flex flex-col gap-6" onKeyDown={press}>
      <Field
        label="Repository"
        hint="Cloned fresh from GitHub. Work you haven't pushed stays on this computer."
      >
        <p
          data-testid="cloud-copy-repository"
          className="font-mono text-[13px] break-all text-fg select-text"
        >
          <VisibleName text={repository} />
        </p>
      </Field>
      <Field
        label="Lead agent"
        hint="It signs in once, in the copy's own terminal, and keeps that sign-in through sleep."
      >
        <Select
          label="Lead agent"
          testId="cloud-copy-agent"
          value={agent}
          disabled={busy || installed.length === 0}
          onChange={(next) => {
            onDraft({ ...draft, agent: next });
          }}
          options={installed.map((value) => ({ value, label: choiceOf(choices, value).name }))}
          className="w-full max-w-[280px]"
        />
      </Field>
      <Field
        label="Size"
        hint={`${String(Number(size) * 2)} GB of memory with ${size} vCPU, billed by Vercel while the copy is on.`}
      >
        <Segmented
          label="Size"
          value={size}
          onChange={(next) => {
            onDraft({ ...draft, size: next });
          }}
          options={sizes
            .filter((value) => pro || value !== "8")
            .map((value) => ({ value, label: `${value} vCPU`, testId: `cloud-size-${value}` }))}
        />
      </Field>
      <Field
        label="Sleep when quiet for"
        hint={`Quiet means no agent at work and nothing printed. Sleeping keeps every file. ${pro ? "Vercel stops any session after 24 hours." : "On Hobby, Vercel stops any session after 45 minutes."}`}
      >
        <Segmented
          label="Sleep when quiet for"
          value={quiet}
          onChange={(next) => {
            onDraft({ ...draft, quiet: next });
          }}
          options={quiets
            .filter((value) => pro || value !== "2h")
            .map((value) => ({
              value,
              label: quietNames[value],
              testId: `cloud-quiet-${value}`,
            }))}
        />
      </Field>
      <div className="flex flex-col items-start gap-2">
        <label htmlFor={setupId} className="text-[13px] font-semibold text-fg">
          Setup command
        </label>
        <Input
          id={setupId}
          testId="cloud-copy-setup"
          className="w-full font-mono"
          value={setup}
          maxLength={2000}
          placeholder="npm ci"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          readOnly={busy}
          onChange={(event) => {
            onDraft({ ...draft, setup: event.target.value });
          }}
        />
        <p className={note}>Runs once after the clone, in the copy. Leave it empty to skip it.</p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem !== null && (
          <p
            role="alert"
            data-testid="cloud-copy-problem"
            className="min-w-0 flex-1 text-[12px] break-words text-danger"
          >
            {visibleText(problem)}
          </p>
        )}
        <Button
          testId="cloud-copy-add"
          disabled={busy || installed.length === 0}
          shortcut={shortcutLabel({ key: "↵", ctrlAlone: true }, platform)}
          onClick={add}
        >
          Add to the cloud
        </Button>
      </div>
    </div>
  );
}

function Waiting({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div data-testid="cloud-copy-waiting" className="flex flex-col items-start gap-3">
      <p className="text-[13px] break-words text-fg2">{message}</p>
      {children}
    </div>
  );
}

export function AddCloudCopyPage({
  project,
  cloud,
  onBack,
  onSettings,
  onShowAgents,
  onAskLink,
  notify,
  start,
  frame,
  edges,
}: AddCloudCopyProps) {
  const [repository, setRepository] = useState<Repository>({ kind: "reading" });
  const [again, setAgain] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let current = true;
    void invoke("cloud.repository", { projectId: project.id }).then((answer) => {
      if (!current) return;
      if (!answer.ok) setRepository({ kind: "unread", message: answer.error.message });
      else if (answer.value.repository === null) setRepository({ kind: "none" });
      else setRepository({ kind: "known", name: answer.value.repository });
    });
    return () => {
      current = false;
    };
  }, [project.id]);
  const copy = repository.kind === "known" ? copyFor(cloud, repository.name) : undefined;
  const unmade = copy?.state === "failed" && copy.step === "start";
  const body = () => {
    if (repository.kind === "reading") return <Waiting message="Reading the project" />;
    if (repository.kind === "unread") return <Waiting message={visibleText(repository.message)} />;
    if (repository.kind === "none") {
      return (
        <Waiting message="A cloud copy is cloned from GitHub, and this project's origin isn't a github.com repository. Push it to GitHub, then come back." />
      );
    }
    if (copy !== undefined && !(unmade && again === copy.id)) {
      return (
        <div className="flex flex-col gap-4">
          {copy.step === null ? (
            <p data-testid="cloud-copy-state" className="text-[13px] text-fg2">
              {stateSentences[copy.state]}
            </p>
          ) : (
            <CopySteps copy={copy} />
          )}
          {copy.state === "making" && copy.step === "github" && (
            <GithubSignIn copy={copy.id} onAskLink={onAskLink} notify={notify} />
          )}
          {copy.problem !== null && (
            <p
              role="alert"
              data-testid="cloud-copy-problem"
              className="text-[13px] break-words text-danger"
            >
              {visibleText(copy.problem)}
            </p>
          )}
          {unmade && (
            <div>
              <Button
                testId="cloud-copy-again"
                onClick={() => {
                  setAgain(copy.id);
                }}
              >
                Try again
              </Button>
            </div>
          )}
        </div>
      );
    }
    const form = (
      <CopyForm
        cloud={cloud}
        repository={repository.name}
        draft={draft}
        onDraft={setDraft}
        onAsked={() => {
          setAsked(true);
        }}
      />
    );
    if (asked) return form;
    const unread = unreadPart(cloud);
    if (unread !== null) return <Waiting message={unread} />;
    const missing = missingPart(cloud);
    if (missing !== null) {
      return (
        <Waiting message={missing}>
          <Button testId="cloud-copy-settings" onClick={onSettings}>
            Open Settings
          </Button>
        </Waiting>
      );
    }
    if (!cloud.copies.read) {
      return <Waiting message={visibleText(cloud.copies.problem ?? "Reading your cloud copies")} />;
    }
    return form;
  };
  return (
    <Page
      parent={{
        name: project.name,
        onOpen: () => {
          onShowAgents(project.id);
        },
      }}
      here="Add a cloud copy"
      title="Add a cloud copy"
      lead="Its own sandbox in your Vercel account, where agents keep working while this computer is off."
      testId="cloud-copy-page"
      onBack={onBack}
      frame={frame}
      edges={edges}
      focusFirst="[data-testid='cloud-copy-page-back']"
      start={start}
    >
      {body()}
    </Page>
  );
}

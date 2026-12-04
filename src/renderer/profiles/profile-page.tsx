import { useEffect, useId, useState, type ReactNode } from "react";
import type {
  BridgeRequest,
  BridgeResponse,
  ProfileView,
  ProjectView,
} from "../../shared/bridge-contract.ts";
import { profileLimits, profileTools, type ProfileTool } from "../../shared/profiles.ts";
import { projectHues, type ProjectHue } from "../../shared/project-glyph.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { HueSwatches } from "../ui/hue-swatches.tsx";
import { Input } from "../ui/input.tsx";
import { ProfileMark } from "../ui/profile-mark.tsx";
import { Segmented } from "../ui/segmented.tsx";
import type { Notify } from "../ui/toast.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { Page } from "../window/page.tsx";
import type { Frame } from "../window/top-row.tsx";
import {
  AccountState,
  AccountValue,
  Line,
  Path,
  SignInButton,
  partOf,
  sameAsYours,
  toolNames,
  useStatuses,
} from "./account-lines.tsx";
import { SignInTerminal } from "./sign-in-terminal.tsx";
import { useProfiles } from "./use-profiles.tsx";

type Choice = "same" | "own";
type Environment = BridgeResponse<"profiles.environment">;
interface Draft {
  name: string;
  hue: ProjectHue;
  parts: Record<ProfileTool, { choice: Choice; copy: boolean }>;
  commits: { choice: Choice; name: string; email: string };
}
interface ProfilePageProps {
  id: string | null;
  projects: readonly ProjectView[];
  onBack: () => void;
  onAskLink: (address: string) => void;
  notify: Notify;
  frame: Frame;
  edges: { left: number; right: number };
  start: ReactNode;
}

const copyLines: Readonly<Record<ProfileTool, readonly [string, string]>> = {
  claude: [
    "Copies settings, CLAUDE.md, skills, agents, commands, plugins and MCP servers from your setup, once.",
    "Never your login, history or conversations, and no API key or key helper.",
  ],
  codex: [
    "Copies config.toml, AGENTS.md, prompts and skills from your setup, once.",
    "Never your login, history or sessions, and no API key.",
  ],
  gh: ["Copies config.yml from your setup, once.", "Never your login or a token."],
};
const ownLabels: Readonly<Record<ProfileTool | "commits", string>> = {
  claude: "Own account",
  codex: "Own account",
  gh: "Own account",
  commits: "Own name and email",
};
const badEmail = "That email doesn't look right. Use one like you@example.com.";

function choices(part: ProfileTool | "commits") {
  return [
    { value: "same", label: sameAsYours, testId: `profile-${part}-same` },
    { value: "own", label: ownLabels[part], testId: `profile-${part}-own` },
  ] as const;
}

function draftOf(stored: ProfileView | undefined, taken: readonly ProjectHue[]): Draft {
  const part = (tool: ProfileTool) => ({
    choice: (stored?.parts[tool] ?? null) === null ? ("same" as const) : ("own" as const),
    copy: true,
  });
  return {
    name: stored?.name ?? "",
    hue: stored?.hue ?? projectHues.find((hue) => !taken.includes(hue)) ?? "sky",
    parts: { claude: part("claude"), codex: part("codex"), gh: part("gh") },
    commits: {
      choice: (stored?.commits ?? null) === null ? "same" : "own",
      name: stored?.commits?.name ?? "",
      email: stored?.commits?.email ?? "",
    },
  };
}

function requestOf(id: string | null, draft: Draft): BridgeRequest<"profiles.save"> {
  const { commits } = draft;
  return {
    id,
    name: draft.name.trim(),
    hue: draft.hue,
    parts: draft.parts,
    commits:
      commits.choice === "own" ? { name: commits.name.trim(), email: commits.email.trim() } : null,
  };
}

function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

function shownValue(name: string, value: string): string {
  if (!name.startsWith("git config ")) return `${name}=${value}`;
  return `${name} ${value === "" ? '""' : value}`;
}

function EnvironmentBox({ environment }: { environment: Environment | null }) {
  const comment = "text-dim";
  return (
    <div
      data-testid="profile-environment"
      className="overflow-x-auto rounded-[8px] border border-line bg-bg px-3 py-[10px] font-mono text-[11.5px] leading-[1.7] whitespace-pre text-fg2"
    >
      {environment === null ? (
        <span className={comment}># reading…</span>
      ) : environment.set.length === 0 && environment.removed.length === 0 ? (
        <span className={comment}># exactly as your setup</span>
      ) : (
        <>
          {environment.set.length > 0 && <div className={comment}># set</div>}
          {environment.set.map(([name, value]) => (
            <div key={`${name} ${value}`}>
              <VisibleName text={shownValue(name, value)} />
            </div>
          ))}
          {environment.removed.length > 0 && (
            <>
              <div className={comment}>
                # removed, so a key from your shell can never stand in for the profile
              </div>
              <div className="text-sigfg">{environment.removed.join("  ")}</div>
            </>
          )}
          <div className={comment}># everything else exactly as your setup</div>
        </>
      )}
    </div>
  );
}

function RemoveProfileDialog({
  profile,
  projects,
  onClose,
  onRemove,
}: {
  profile: ProfileView;
  projects: readonly string[];
  onClose: () => void;
  onRemove: () => void;
}) {
  const folders = profileTools.flatMap((tool) => profile.parts[tool] ?? []);
  return (
    <Dialog
      title={`Remove ${visibleText(profile.name)}`}
      description={
        projects.length === 0
          ? "No project uses it."
          : `${projects.length === 1 ? "1 project goes" : `${String(projects.length)} projects go`} back to your setup.`
      }
      testId="remove-profile-dialog"
      returnFocusTo="profile-remove"
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" onClick={onClose} testId="remove-profile-cancel" autoFocus>
            Cancel
          </Button>
          <Button onClick={onRemove} testId="remove-profile-confirm">
            Remove profile
          </Button>
        </>
      }
    >
      {projects.length > 0 && (
        <ul data-testid="remove-profile-projects" className="flex flex-col gap-1 text-[13px]">
          {projects.map((name, index) => (
            <li key={`${String(index)} ${name}`} className="font-semibold break-words">
              <VisibleName text={name} />
            </li>
          ))}
        </ul>
      )}
      {folders.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-[13px] text-fg2">
            {folders.length === 1
              ? "Its folder stays where it is, with its login."
              : "Its folders stay where they are, with their logins."}
          </p>
          {folders.map((folder) => (
            <Path key={folder} text={folder} />
          ))}
        </div>
      )}
    </Dialog>
  );
}

export function ProfilePage({
  id,
  projects,
  onBack,
  onAskLink,
  notify,
  frame,
  edges,
  start,
}: ProfilePageProps) {
  const baseId = useId();
  const { profiles, used, refresh } = useProfiles();
  const [stored, setStored] = useState(() => profiles.find((profile) => profile.id === id));
  const [draft, setDraft] = useState(() =>
    draftOf(
      stored,
      profiles.map(({ hue }) => hue),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const [read, setRead] = useState<{ of: ProfileView; environment: Environment } | null>(null);
  const [signing, setSigning] = useState<ProfileTool | null>(null);
  const [removing, setRemoving] = useState(false);
  const savedId = stored?.id ?? null;
  const statuses = useStatuses(savedId === null ? [] : [savedId]);
  const answer = savedId === null ? undefined : statuses.of(savedId);
  const gone = id !== null && stored === undefined;

  useEffect(() => {
    if (gone) onBack();
  }, [gone, onBack]);

  useEffect(() => {
    if (stored === undefined) return;
    let current = true;
    void invoke("profiles.environment", { id: stored.id }).then((result) => {
      if (current && result.ok) setRead({ of: stored, environment: result.value });
    });
    return () => {
      current = false;
    };
  }, [stored]);
  const environment = read !== null && read.of === stored ? read.environment : null;

  const commitsReady =
    draft.commits.choice === "same" ||
    (draft.commits.name.trim() !== "" && draft.commits.email.trim() !== "");
  const ready = draft.name.trim() !== "" && commitsReady;
  const email = draft.commits.email.trim();
  const emailFits =
    draft.commits.choice === "same" ||
    (/^[^\s@]+@[^\s@]+$/u.test(email) && email.length <= profileLimits.emailChars);

  const change = (next: Draft) => {
    setDraft(next);
    setSaid(null);
  };

  const persist = async (request: BridgeRequest<"profiles.save">) => {
    const result = await invoke("profiles.save", request);
    if (!result.ok) {
      setSaid(result.error.message);
      return undefined;
    }
    void refresh();
    return result.value;
  };

  const save = async () => {
    if (busy || !ready) return;
    if (!emailFits) {
      setSaid(badEmail);
      return;
    }
    setBusy(true);
    setSaid(null);
    const saved = await persist(requestOf(savedId, draft));
    setBusy(false);
    if (saved === undefined) return;
    if (savedId !== null) {
      if (saved.skipped.length > 0) {
        notify(`Satellite didn't copy ${listed(saved.skipped)}.`, "notice");
      }
      onBack();
      return;
    }
    setSkipped(saved.skipped);
    setStored(saved.profile);
    setDraft(draftOf(saved.profile, []));
  };

  const chooseFolder = async (tool: ProfileTool) => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    let profileId = savedId;
    if (profileId === null) {
      if (!ready || !emailFits) {
        setBusy(false);
        setSaid(ready ? badEmail : "Name the profile first, then choose its folder.");
        return;
      }
      const parts = { ...draft.parts, [tool]: { choice: "same", copy: false } };
      const saved = await persist({ ...requestOf(null, draft), parts });
      if (saved === undefined) {
        setBusy(false);
        return;
      }
      profileId = saved.profile.id;
      setSkipped(saved.skipped);
      setStored(saved.profile);
    }
    const result = await invoke("profiles.choose-folder", { id: profileId, tool });
    setBusy(false);
    if (!result.ok) {
      setSaid(result.error.message);
      return;
    }
    if (result.value.outcome === "canceled") return;
    const chosen = result.value.profile;
    setStored(chosen);
    setDraft((current) => ({
      ...current,
      parts: { ...current.parts, [tool]: { choice: "own", copy: false } },
    }));
    void refresh();
    statuses.ask(chosen.id);
  };

  const remove = async () => {
    if (stored === undefined) return;
    setRemoving(false);
    const result = await invoke("profiles.remove", { id: stored.id });
    if (!result.ok) {
      setSaid(result.error.message);
      return;
    }
    await refresh();
    onBack();
  };

  if (gone) return null;
  const shownName = draft.name.trim() === "" ? "New profile" : draft.name.trim();
  const title = stored === undefined ? "New profile" : visibleText(stored.name);
  const projectNames = projects
    .filter(({ id: projectId }) =>
      used.some((entry) => entry.projectId === projectId && entry.profileId === savedId),
    )
    .map(({ name }) => name);

  return (
    <Page
      parent={{
        name: "Profiles",
        tooltip: "Back to Profiles in Settings",
        testId: "profile-page-profiles",
        onOpen: onBack,
      }}
      here={title}
      title={title}
      lead={
        stored === undefined
          ? "Starts as a copy of your setup. Give a tool its own account only where you need one."
          : "Each tool runs as your setup until you give it its own account here."
      }
      testId="profile-page"
      returnTo="sidebar-settings"
      onBack={onBack}
      frame={frame}
      edges={edges}
      focusFirst="[data-testid='profile-name']"
      start={start}
    >
      <div className="overflow-hidden rounded-[10px] border border-line bg-raised">
        <Line
          name="Name"
          end={<ProfileMark name={shownName} hue={draft.hue} testId="profile-mark-preview" />}
        >
          <Input
            id={`${baseId}-name`}
            testId="profile-name"
            aria-label="Name"
            className="w-[220px] max-w-full"
            value={draft.name}
            placeholder="Work"
            maxLength={profileLimits.nameChars}
            spellCheck={false}
            autoComplete="off"
            readOnly={busy}
            onChange={(event) => {
              change({ ...draft, name: event.target.value });
            }}
          />
        </Line>
        <Line name="Colour">
          <HueSwatches
            value={draft.hue}
            onChange={(hue) => {
              change({ ...draft, hue });
            }}
            testPrefix="profile-hue"
          />
        </Line>
        {profileTools.map((tool) => {
          const part = draft.parts[tool];
          const folder = stored?.parts[tool] ?? null;
          const own = part.choice === "own";
          const status = partOf(answer, tool);
          return (
            <div key={tool} className="border-t border-line">
              <Line
                name={toolNames[tool]}
                testId={`profile-${tool}`}
                top
                end={
                  own &&
                  folder !== null && (
                    <>
                      <AccountState status={status} testId={`profile-${tool}-state`} />
                      <SignInButton
                        tool={tool}
                        onSignIn={() => {
                          setSigning(tool);
                        }}
                        testId={`profile-${tool}-sign-in`}
                      />
                    </>
                  )
                }
              >
                <Segmented
                  label={toolNames[tool]}
                  value={part.choice}
                  options={choices(tool)}
                  onChange={(choice) => {
                    change({
                      ...draft,
                      parts: { ...draft.parts, [tool]: { choice, copy: true } },
                    });
                  }}
                />
                {own && folder === null && (
                  <div className="mt-[10px] flex flex-col items-start gap-1">
                    <label className="flex items-center gap-2 text-[12.5px]">
                      <Checkbox
                        checked={part.copy}
                        onChange={(copy) => {
                          change({
                            ...draft,
                            parts: { ...draft.parts, [tool]: { ...part, copy } },
                          });
                        }}
                        testId={`profile-${tool}-copy`}
                      />
                      Start with your setup&apos;s settings
                    </label>
                    <p className="text-[12px] leading-normal text-dim">
                      {copyLines[tool][0]}
                      <br />
                      {copyLines[tool][1]}
                    </p>
                  </div>
                )}
                {own && folder !== null && (
                  <div className="mt-2">
                    <AccountValue status={status} fallback={folder} />
                  </div>
                )}
                {!own && folder !== null && (
                  <p className="mt-2 text-[12px] text-dim">Its own folder stays on disk, unused.</p>
                )}
                {own && (
                  <Button
                    variant="secondary"
                    size="small"
                    tooltip="Use a folder this tool already signs in with"
                    disabled={busy}
                    onClick={() => {
                      void chooseFolder(tool);
                    }}
                    testId={`profile-${tool}-choose`}
                    className="mt-2"
                  >
                    Choose folder…
                  </Button>
                )}
              </Line>
              {signing === tool && savedId !== null && (
                <div className="border-t border-line px-[14px] pb-3 pt-3">
                  <SignInTerminal
                    profileId={savedId}
                    tool={tool}
                    onDone={() => {
                      statuses.ask(savedId);
                    }}
                    onClose={() => {
                      setSigning(null);
                    }}
                    onAskLink={onAskLink}
                    notify={notify}
                  />
                </div>
              )}
            </div>
          );
        })}
        <Line name="Commits" testId="profile-commits" top>
          <Segmented
            label="Commits"
            value={draft.commits.choice}
            options={choices("commits")}
            onChange={(choice) => {
              change({ ...draft, commits: { ...draft.commits, choice } });
            }}
          />
          {draft.commits.choice === "own" && (
            <div className="mt-[10px] flex flex-wrap gap-2">
              <Input
                testId="profile-commits-name"
                aria-label="Name for commits"
                className="w-[200px] max-w-full"
                value={draft.commits.name}
                placeholder="Your name"
                maxLength={profileLimits.commitNameChars}
                autoComplete="off"
                readOnly={busy}
                onChange={(event) => {
                  change({ ...draft, commits: { ...draft.commits, name: event.target.value } });
                }}
              />
              <Input
                testId="profile-commits-email"
                aria-label="Email for commits"
                type="email"
                className="w-[240px] max-w-full"
                value={draft.commits.email}
                placeholder="you@example.com"
                maxLength={profileLimits.emailChars}
                spellCheck={false}
                autoComplete="off"
                readOnly={busy}
                onChange={(event) => {
                  change({ ...draft, commits: { ...draft.commits, email: event.target.value } });
                }}
              />
            </div>
          )}
        </Line>
      </div>
      {skipped.length > 0 && (
        <p data-testid="profile-skipped" role="status" className="text-[12px] text-fg2">
          <VisibleName text={`Satellite didn't copy ${listed(skipped)}.`} />
        </p>
      )}
      {stored !== undefined && (
        <section
          aria-label={`What a session in ${visibleText(stored.name)} gets`}
          className="overflow-hidden rounded-[10px] border border-line bg-raised"
        >
          <h3 className="flex h-12 items-center px-[14px] text-[12.5px] font-semibold">
            What a session in {visibleText(stored.name)} gets
          </h3>
          <div className="px-[14px] pb-[14px]">
            <EnvironmentBox environment={environment} />
          </div>
        </section>
      )}
      {said !== null && (
        <p
          role="alert"
          data-testid="profile-said"
          className="text-[12px] text-danger [overflow-wrap:anywhere]"
        >
          {visibleText(said)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {stored !== undefined && (
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              setRemoving(true);
            }}
            testId="profile-remove"
          >
            Remove profile
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" disabled={busy} onClick={onBack} testId="profile-cancel">
          Cancel
        </Button>
        <Button
          disabled={busy || !ready}
          onClick={() => {
            void save();
          }}
          testId="profile-save"
        >
          Save
        </Button>
      </div>
      {removing && stored !== undefined && (
        <RemoveProfileDialog
          profile={stored}
          projects={projectNames}
          onClose={() => {
            setRemoving(false);
          }}
          onRemove={() => {
            void remove();
          }}
        />
      )}
    </Page>
  );
}

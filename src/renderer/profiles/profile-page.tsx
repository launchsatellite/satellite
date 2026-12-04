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
import { Tooltip } from "../ui/tooltip.tsx";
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
  runningIn: (projectId: string) => number;
  onUse: (projectId: string, profileId: string | null, restart: boolean) => Promise<string | null>;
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

function changesAccounts(
  base: ProfileView,
  now: ProfileView,
  request: BridgeRequest<"profiles.save">,
): boolean {
  return (
    profileTools.some(
      (tool) =>
        (base.parts[tool] === null) !== (request.parts[tool].choice === "same") ||
        base.parts[tool] !== now.parts[tool],
    ) || JSON.stringify(base.commits) !== JSON.stringify(request.commits)
  );
}

function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

function shownValue(name: string, value: string): string {
  if (!name.startsWith("git config ")) return `${name}=${value}`;
  return `${name} ${value === "" ? '""' : value}`;
}

function EnvironmentBox({ environment }: { environment: Environment | "failed" | null }) {
  const comment = "text-dim";
  return (
    <div
      data-testid="profile-environment"
      className="rounded-[8px] border border-line bg-bg px-3 py-[10px] font-mono text-[11.5px] leading-[1.7] break-all whitespace-pre-wrap text-fg2"
    >
      {environment === "failed" ? (
        <span className={`font-sans text-[12px] ${comment}`}>
          Satellite couldn&apos;t read what a session here gets. Open this page again to retry.
        </span>
      ) : environment === null ? (
        <span className={comment}># reading…</span>
      ) : environment.set.length === 0 && environment.removed.length === 0 ? (
        <span className={comment}># exactly as your setup</span>
      ) : (
        <>
          {environment.set.length > 0 && <div className={comment}># set</div>}
          {environment.set.map(([name, value, shown]) => (
            <Tooltip
              key={`${name} ${value}`}
              text={shown === value ? undefined : visibleText(shownValue(name, value))}
            >
              <div>
                <VisibleName text={shownValue(name, shown)} />
              </div>
            </Tooltip>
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

function RestartDialog({
  name,
  projects,
  running,
  onClose,
  onSave,
}: {
  name: string;
  projects: readonly string[];
  running: number;
  onClose: () => void;
  onSave: () => void;
}) {
  const shown = visibleText(name);
  const one = running === 1;
  return (
    <Dialog
      title={`Save ${shown} and restart its sessions?`}
      testId="restart-profile-dialog"
      returnFocusTo="profile-save"
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" onClick={onClose} testId="restart-profile-cancel" autoFocus>
            Cancel
          </Button>
          <Button onClick={onSave} testId="restart-profile-confirm">
            Save and restart
          </Button>
        </>
      }
    >
      <p data-testid="restart-profile-body" className="text-[13px] break-words text-fg2">
        {one ? "1 session" : `${String(running)} sessions`} in{" "}
        {listed(projects.map((project) => visibleText(project)))} {one ? "is" : "are"} running as{" "}
        <b className="font-semibold text-fg">{shown}</b>.{" "}
        {one
          ? "It restarts with the new accounts and starts a new conversation"
          : "They restart with the new accounts and start new conversations"}
        , since a conversation stays with the account it ran in.
      </p>
    </Dialog>
  );
}

function MovedDialog({
  name,
  projects,
  running,
  onClose,
  onRestart,
}: {
  name: string;
  projects: readonly string[];
  running: number;
  onClose: () => void;
  onRestart: () => void;
}) {
  const shown = visibleText(name);
  const one = running === 1;
  return (
    <Dialog
      title={`Restart ${shown}'s sessions?`}
      testId="moved-profile-dialog"
      returnFocusTo="profile-save"
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" onClick={onClose} testId="moved-profile-later" autoFocus>
            Later
          </Button>
          <Button onClick={onRestart} testId="moved-profile-restart">
            Restart
          </Button>
        </>
      }
    >
      <p data-testid="moved-profile-body" className="text-[13px] break-words text-fg2">
        {one ? "1 session" : `${String(running)} sessions`} in{" "}
        {listed(projects.map((project) => visibleText(project)))} {one ? "is" : "are"} running with{" "}
        <b className="font-semibold text-fg">{shown}</b>&apos;s old folder.{" "}
        {one
          ? "It restarts with the new one and starts a new conversation"
          : "They restart with the new one and start new conversations"}
        , since a conversation stays with the account it ran in.
      </p>
    </Dialog>
  );
}

function RemoveProfileDialog({
  profile,
  projects,
  running,
  onClose,
  onRemove,
}: {
  profile: ProfileView;
  projects: readonly string[];
  running: number;
  onClose: () => void;
  onRemove: () => void;
}) {
  const folders = profileTools.flatMap((tool) => {
    const full = profile.parts[tool];
    return full === null ? [] : [{ full, shown: profile.shown[tool] ?? full }];
  });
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
      {running > 0 && (
        <p data-testid="remove-profile-running" className="text-[13px] text-fg2">
          {running === 1
            ? "Its 1 running session restarts with your setup and starts a new conversation."
            : `Their ${String(running)} running sessions restart with your setup and start new conversations.`}
        </p>
      )}
      {folders.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-[13px] text-fg2">
            {folders.length === 1
              ? "Its folder stays where it is, with its login."
              : "Its folders stay where they are, with their logins."}
          </p>
          {folders.map(({ full, shown }) => (
            <Path key={full} shown={shown} full={full} />
          ))}
        </div>
      )}
    </Dialog>
  );
}

export function ProfilePage({
  id,
  projects,
  runningIn,
  onUse,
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
  const [base, setBase] = useState(stored);
  const [restarting, setRestarting] = useState<readonly ProjectView[] | null>(null);
  const [moved, setMoved] = useState<readonly ProjectView[] | null>(null);
  const [draft, setDraft] = useState(() =>
    draftOf(
      stored,
      profiles.map(({ hue }) => hue),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const [read, setRead] = useState<{
    of: ProfileView;
    environment: Environment | "failed";
  } | null>(null);
  const [signing, setSigning] = useState<ProfileTool | null>(null);
  const [removing, setRemoving] = useState(false);
  const [unswitched, setUnswitched] = useState<readonly ProjectView[] | null>(null);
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
      if (current) setRead({ of: stored, environment: result.ok ? result.value : "failed" });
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

  const usingThis = () =>
    projects.filter(({ id: projectId }) =>
      used.some((entry) => entry.projectId === projectId && entry.profileId === savedId),
    );
  const switchAll = async (
    toSwitch: readonly ProjectView[],
    profileId: string | null,
    restart: boolean,
  ): Promise<{ projects: readonly ProjectView[]; said: string } | null> => {
    const projects: ProjectView[] = [];
    let message = "";
    for (const project of toSwitch) {
      const failed = await onUse(project.id, profileId, restart);
      if (failed === null) continue;
      projects.push(project);
      message = failed;
    }
    if (projects.length === 0) return null;
    const names = projects.map(({ name }) => visibleText(name));
    return { projects, said: `${message} It didn't finish for ${listed(names)}.` };
  };
  const runningSessions = (listed: readonly ProjectView[]) =>
    listed.reduce((total, { id: projectId }) => total + runningIn(projectId), 0);

  const save = async (confirmed = false) => {
    if (busy || !ready) return;
    if (!emailFits) {
      setSaid(badEmail);
      return;
    }
    const request = requestOf(savedId, draft);
    const using =
      base !== undefined && stored !== undefined && changesAccounts(base, stored, request)
        ? usingThis()
        : [];
    const running = using.filter(({ id: projectId }) => runningIn(projectId) > 0);
    if (!confirmed && running.length > 0) {
      setRestarting(running);
      return;
    }
    setBusy(true);
    setSaid(null);
    const result = await invoke("profiles.save", request);
    if (!result.ok) {
      setBusy(false);
      setSaid(result.error.message);
      return;
    }
    const saved = result.value;
    const failed = await switchAll(using, saved.profile.id, true);
    await refresh();
    setBusy(false);
    if (failed !== null) {
      setStored(saved.profile);
      setSaid(failed.said);
      return;
    }
    if (savedId !== null) {
      if (saved.skipped.length > 0) {
        notify(`Satellite didn't copy ${listed(saved.skipped)}.`, "notice");
      }
      onBack();
      return;
    }
    setSkipped(saved.skipped);
    setStored(saved.profile);
    setBase(saved.profile);
    setDraft(draftOf(saved.profile, []));
  };

  const chooseFolder = async (tool: ProfileTool) => {
    if (busy || savedId === null) return;
    setBusy(true);
    setSaid(null);
    if (signing === tool) setSigning(null);
    const result = await invoke("profiles.choose-folder", { id: savedId, tool });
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
      parts: { ...current.parts, [tool]: { choice: "own", copy: true } },
    }));
    statuses.ask(chosen.id);
    const using = usingThis();
    const failed = await switchAll(using, chosen.id, false);
    if (using.length === 0) await refresh();
    if (failed !== null) {
      setSaid(failed.said);
      return;
    }
    setBase(chosen);
    const running = using.filter(({ id: projectId }) => runningIn(projectId) > 0);
    if (running.length > 0) setMoved(running);
  };

  const remove = async () => {
    if (stored === undefined) return;
    setRemoving(false);
    const using = unswitched ?? usingThis();
    if (unswitched === null) {
      const result = await invoke("profiles.remove", { id: stored.id });
      if (!result.ok) {
        setSaid(result.error.message);
        return;
      }
    }
    const failed = await switchAll(using, null, true);
    await refresh();
    setUnswitched(failed?.projects ?? null);
    if (failed !== null) {
      setSaid(failed.said);
      return;
    }
    onBack();
  };

  if (gone) return null;
  const changed =
    stored !== undefined &&
    JSON.stringify(requestOf(savedId, draft)) !==
      JSON.stringify(requestOf(savedId, draftOf(stored, [])));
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
                    if (choice === "same" && signing === tool) setSigning(null);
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
                    <AccountValue
                      status={status}
                      fallback={{ full: folder, shown: stored?.shown[tool] ?? folder }}
                    />
                  </div>
                )}
                {!own && folder !== null && (
                  <p className="mt-2 text-[12px] text-dim">Its own folder stays on disk, unused.</p>
                )}
                {own && (
                  <Button
                    variant="secondary"
                    size="small"
                    tooltip={
                      savedId === null
                        ? "Save the profile first, then choose its folder"
                        : "Use a folder this tool already signs in with"
                    }
                    disabled={busy || savedId === null}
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
                      statuses.ask(savedId, true);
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
          <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 px-[14px] py-2">
            <h3 className="text-[12.5px] font-semibold">
              What a session in {visibleText(stored.name)} gets
            </h3>
            {changed && (
              <p data-testid="profile-environment-saved" className="text-[12px] text-dim">
                Shows the saved profile. Save to update it.
              </p>
            )}
          </div>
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
      {restarting !== null && stored !== undefined && (
        <RestartDialog
          name={stored.name}
          projects={restarting.map(({ name }) => name)}
          running={runningSessions(restarting)}
          onClose={() => {
            setRestarting(null);
          }}
          onSave={() => {
            setRestarting(null);
            void save(true);
          }}
        />
      )}
      {moved !== null && stored !== undefined && (
        <MovedDialog
          name={stored.name}
          projects={moved.map(({ name }) => name)}
          running={runningSessions(moved)}
          onClose={() => {
            setMoved(null);
          }}
          onRestart={() => {
            setMoved(null);
            void switchAll(moved, stored.id, true).then((failed) => {
              if (failed !== null) setSaid(failed.said);
            });
          }}
        />
      )}
      {removing && stored !== undefined && (
        <RemoveProfileDialog
          profile={stored}
          projects={unswitched?.map(({ name }) => name) ?? projectNames}
          running={runningSessions(unswitched ?? usingThis())}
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

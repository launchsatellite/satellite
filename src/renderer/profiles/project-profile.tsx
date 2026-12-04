import { useState } from "react";
import type { AccountStatus, ProfileView, ProjectView } from "../../shared/bridge-contract.ts";
import { profileTools, type ProfileTool } from "../../shared/profiles.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Select } from "../ui/select.tsx";
import type { Notify } from "../ui/toast.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import {
  AccountState,
  AccountValue,
  CommitsValue,
  Line,
  SignInButton,
  accountText,
  partOf,
  sameAsYours,
  toolNames,
  useStatuses,
  type Asked,
} from "./account-lines.tsx";
import { SignInTerminal } from "./sign-in-terminal.tsx";
import { useProfiles } from "./use-profiles.tsx";

interface ProjectProfileProps {
  project: ProjectView;
  running: number;
  onUse: (profileId: string | null) => Promise<void>;
  onEdit: (id: string) => void;
  onAskLink: (address: string) => void;
  notify: Notify;
}

const yoursValue = "yours";
const yourSetup = "your setup";
const unpickedWords = {
  gone: "This project's profile is gone. Pick one to start again.",
  unsure: "Satellite can't tell this project's profile. Pick one to start again.",
} as const;

function signedInAccount(status: AccountStatus | "failed" | undefined): string | null {
  return status !== undefined && status !== "failed" && status.state === "signed-in"
    ? status.account
    : null;
}

function accountOf(profile: ProfileView | undefined, of: (id: string | null) => Asked) {
  const yours = of(null);
  if (profile === undefined) return signedInAccount(partOf(yours, "claude"));
  const own = of(profile.id);
  const claude = profile.parts.claude === null ? partOf(yours, "claude") : partOf(own, "claude");
  const owned = profileTools
    .filter((tool) => profile.parts[tool] !== null)
    .map((tool) => signedInAccount(partOf(own, tool)));
  return [signedInAccount(claude), ...owned].find((account) => account !== null) ?? null;
}

function sessionWords(count: number): { running: string; restart: string } {
  return count === 1
    ? { running: "1 session is running as", restart: "It restarts with" }
    : { running: `${String(count)} sessions are running as`, restart: "They restart with" };
}

function SwitchDialog({
  project,
  from,
  to,
  account,
  running,
  onClose,
  onSwitch,
}: {
  project: string;
  from: string;
  to: string;
  account: string | null;
  running: number;
  onClose: () => void;
  onSwitch: () => void;
}) {
  const words = sessionWords(running);
  return (
    <Dialog
      title={`Switch ${visibleText(project)} to ${visibleText(to)}?`}
      testId="switch-profile-dialog"
      returnFocusTo="project-profile"
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" onClick={onClose} testId="switch-profile-cancel" autoFocus>
            Cancel
          </Button>
          <Button onClick={onSwitch} testId="switch-profile-confirm">
            Switch and restart
          </Button>
        </>
      }
    >
      <p data-testid="switch-profile-body" className="text-[13px] break-words text-fg2">
        {words.running} <b className="font-semibold text-fg">{visibleText(from)}</b>.{" "}
        {words.restart} <b className="font-semibold text-fg">{visibleText(to)}</b>
        {account === null ? "" : `, ${visibleText(account)},`}{" "}
        {running === 1 ? "and starts a new conversation" : "and start new conversations"}, since a
        conversation stays with the account it ran in.
      </p>
    </Dialog>
  );
}

function SameValue({ status }: { status: AccountStatus | "failed" | undefined }) {
  const account =
    status === undefined || status === "failed" || status.state === "same"
      ? null
      : accountText(status);
  return (
    <>
      {account !== null && (
        <span className="block break-words">
          <VisibleName text={account} />
        </span>
      )}
      <span className="block text-[11.5px] text-dim">{sameAsYours}</span>
    </>
  );
}

export function ProjectProfile({
  project,
  running,
  onUse,
  onEdit,
  onAskLink,
  notify,
}: ProjectProfileProps) {
  const { profiles, profileOf, unpicked } = useProfiles();
  const lost = unpicked(project.id);
  const shown = profiles.length > 0 || lost !== undefined;
  const statuses = useStatuses(shown ? [null, ...profiles.map(({ id }) => id)] : []);
  const [asking, setAsking] = useState<ProfileView | null | undefined>(undefined);
  const [signing, setSigning] = useState<ProfileTool | null>(null);
  const [switching, setSwitching] = useState(false);
  if (!shown) return null;
  const current = profileOf(project.id);
  const yours = statuses.of(null);
  const own = current === undefined ? undefined : statuses.of(current.id);
  const yourCommits = yours === undefined || yours === "failed" ? null : yours.commits;
  const nameOf = (profile: ProfileView | undefined | null) => profile?.name ?? yourSetup;
  const options = [
    { value: yoursValue, label: "Your setup" },
    ...profiles.map(({ id, name }) => ({ value: id, label: visibleText(name) })),
  ];
  const apply = (profileId: string | null) => {
    setSwitching(true);
    void onUse(profileId).finally(() => {
      setSwitching(false);
    });
  };
  const pick = (value: string) => {
    const next = profiles.find(({ id }) => id === value) ?? null;
    if (lost === undefined && (next?.id ?? null) === (current?.id ?? null)) return;
    setSigning(null);
    if (running > 0) setAsking(next);
    else apply(next?.id ?? null);
  };
  return (
    <section
      aria-label="Profile"
      data-testid="project-profile-section"
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-display text-[15px] leading-5 font-bold tracking-[-0.02em]">Profile</h3>
        <Select
          value={lost === undefined ? (current?.id ?? yoursValue) : ""}
          options={options}
          onChange={pick}
          label="Profile"
          disabled={switching}
          testId="project-profile"
          className="ml-auto w-[260px]"
        />
      </div>
      {lost !== undefined ? (
        <p data-testid="project-profile-unpicked" className="text-[12px] text-dim">
          {unpickedWords[lost]}
        </p>
      ) : (
        <div className="overflow-hidden rounded-[10px] border border-line bg-raised">
          {profileTools.map((tool) => {
            const folder = current?.parts[tool] ?? null;
            const part = partOf(folder === null ? yours : own, tool);
            const signedOut =
              part !== undefined && part !== "failed" && part.state === "signed-out";
            return (
              <Line
                key={tool}
                name={toolNames[tool]}
                testId={`project-profile-${tool}`}
                end={
                  <>
                    <AccountState status={part} testId={`project-profile-${tool}-state`} />
                    {signedOut && folder !== null && (
                      <SignInButton
                        tool={tool}
                        onSignIn={() => {
                          setSigning(tool);
                        }}
                        testId={`project-profile-${tool}-sign-in`}
                      />
                    )}
                  </>
                }
              >
                {current !== undefined && folder === null ? (
                  <SameValue status={part} />
                ) : (
                  <AccountValue
                    status={part}
                    fallback={
                      folder === null
                        ? null
                        : { full: folder, shown: current?.shown[tool] ?? folder }
                    }
                  />
                )}
              </Line>
            );
          })}
          <Line name="Commits" testId="project-profile-commits">
            {current === undefined ? (
              yours === undefined ? (
                <span className="text-dim">Checking…</span>
              ) : (
                <CommitsValue commits={yourCommits} mine />
              )
            ) : current.commits !== null ? (
              <CommitsValue commits={current.commits} mine={false} />
            ) : (
              <>
                {yourCommits !== null && (
                  <span className="block break-words">
                    <VisibleName text={`${yourCommits.name} <${yourCommits.email}>`} />
                  </span>
                )}
                <span className="block text-[11.5px] text-dim">{sameAsYours}</span>
              </>
            )}
          </Line>
          {signing !== null && current !== undefined && (
            <div className="border-t border-line p-3">
              <SignInTerminal
                key={signing}
                profileId={current.id}
                tool={signing}
                onDone={() => {
                  statuses.ask(current.id, true);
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
      )}
      {current !== undefined && (
        <p className="text-[12px] text-dim">
          <Button
            variant="link"
            onClick={() => {
              onEdit(current.id);
            }}
            testId="project-profile-edit"
          >
            Edit {visibleText(current.name)} in Settings
          </Button>
        </p>
      )}
      {asking !== undefined && (
        <SwitchDialog
          project={project.name}
          from={nameOf(current)}
          to={nameOf(asking)}
          account={accountOf(asking ?? undefined, statuses.of)}
          running={running}
          onClose={() => {
            setAsking(undefined);
          }}
          onSwitch={() => {
            setAsking(undefined);
            apply(asking?.id ?? null);
          }}
        />
      )}
    </section>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { profileLimits, profileTools, type ProfileTool } from "../../shared/profiles.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { ProfileMark } from "../ui/profile-mark.tsx";
import type { Notify } from "../ui/toast.tsx";
import {
  AccountState,
  AccountValue,
  Line,
  SignInButton,
  isSignedIn,
  partOf,
  sameAsYours,
  toolNames,
  useStatuses,
} from "./account-lines.tsx";
import { SignInTerminal } from "./sign-in-terminal.tsx";
import { AccountLimits } from "./usage-meters.tsx";
import { useProfiles } from "./use-profiles.tsx";

interface ProfilesSectionProps {
  projectCount: number;
  onEdit: (id: string) => void;
  onAskLink: (address: string) => void;
  notify: Notify;
}

const fullSentence = `Satellite keeps up to ${String(profileLimits.profiles)} profiles.`;

function projectsWords(count: number): string {
  if (count === 0) return "No projects";
  return count === 1 ? "1 project" : `${String(count)} projects`;
}

function Card({
  head,
  testId,
  children,
}: {
  head: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="overflow-hidden rounded-[10px] border border-line bg-raised"
    >
      <div className="flex h-12 items-center gap-[10px] border-b border-line px-[14px] text-[13px] font-semibold">
        {head}
      </div>
      <div>{children}</div>
    </div>
  );
}

function Count({ count }: { count: number }) {
  return (
    <span className="text-[12px] font-normal whitespace-nowrap text-dim">
      {projectsWords(count)}
    </span>
  );
}

export function NewProfileButton({ onNew }: { onNew: () => void }) {
  const full = useProfiles().profiles.length >= profileLimits.profiles;
  return (
    <Button
      onClick={onNew}
      disabled={full}
      tooltip={full ? fullSentence : undefined}
      testId="profiles-new"
    >
      New profile
    </Button>
  );
}

export function ProfilesSection({ projectCount, onEdit, onAskLink, notify }: ProfilesSectionProps) {
  const { profiles, used, elsewhere, notice, failed, refresh } = useProfiles();
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const statuses = useStatuses([null, ...profiles.map(({ id }) => id)]);
  const [signing, setSigning] = useState<{ id: string; tool: ProfileTool } | null>(null);
  const yours = statuses.of(null);
  const usedBy = (id: string) => used.filter(({ profileId }) => profileId === id).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12px] text-dim">
        A profile gives a tool another account. Projects pick one in Project settings.
      </p>
      {failed && (
        <div data-testid="profiles-failed" className="flex items-center gap-3">
          <p role="status" className="text-[12px] text-fg2">
            Satellite couldn't read your profiles.
          </p>
          <Button onClick={() => void refresh()} testId="profiles-retry">
            Try again
          </Button>
        </div>
      )}
      {notice !== null && (
        <p role="status" data-testid="profiles-notice" className="text-[12px] text-fg2">
          {visibleText(notice)}
        </p>
      )}
      <Card
        testId="profiles-yours"
        head={
          <>
            <span>Your setup</span>
            <Count count={Math.max(0, projectCount - elsewhere)} />
          </>
        }
      >
        {profileTools.map((tool) => (
          <Line
            key={tool}
            name={toolNames[tool]}
            testId={`profiles-yours-${tool}`}
            end={
              <AccountState status={partOf(yours, tool)} testId={`profiles-yours-${tool}-state`} />
            }
          >
            <AccountValue status={partOf(yours, tool)} fallback={null} />
            {isSignedIn(partOf(yours, tool)) && (
              <AccountLimits id={null} tool={tool} testId={`profiles-yours-${tool}-limits`} />
            )}
          </Line>
        ))}
      </Card>
      {profiles.map((profile, index) => {
        const testId = `profiles-${String(index + 1)}`;
        const answer = statuses.of(profile.id);
        const name = visibleText(profile.name);
        return (
          <Card
            key={profile.id}
            testId={testId}
            head={
              <>
                <ProfileMark name={profile.name} hue={profile.hue} testId={`${testId}-mark`} />
                <Count count={usedBy(profile.id)} />
                <span className="flex-1" />
                <Button
                  variant="secondary"
                  size="small"
                  label={`Edit ${name}`}
                  onClick={() => {
                    onEdit(profile.id);
                  }}
                  testId={`${testId}-edit`}
                >
                  Edit
                </Button>
              </>
            }
          >
            {profileTools.map((tool) => {
              const folder = profile.parts[tool];
              const part = partOf(answer, tool);
              const signedOut =
                part !== undefined && part !== "failed" && part.state === "signed-out";
              return (
                <Line
                  key={tool}
                  name={toolNames[tool]}
                  testId={`${testId}-${tool}`}
                  end={
                    folder !== null && (
                      <>
                        <AccountState status={part} testId={`${testId}-${tool}-state`} />
                        {signedOut && (
                          <SignInButton
                            tool={tool}
                            onSignIn={() => {
                              setSigning({ id: profile.id, tool });
                            }}
                            testId={`${testId}-${tool}-sign-in`}
                          />
                        )}
                      </>
                    )
                  }
                >
                  {folder === null ? (
                    <span className="text-dim">{sameAsYours}</span>
                  ) : (
                    <>
                      <AccountValue
                        status={part}
                        fallback={{ full: folder, shown: profile.shown[tool] ?? folder }}
                      />
                      {isSignedIn(part) && (
                        <AccountLimits
                          id={profile.id}
                          tool={tool}
                          testId={`${testId}-${tool}-limits`}
                        />
                      )}
                    </>
                  )}
                </Line>
              );
            })}
            {signing?.id === profile.id && (
              <div className="border-t border-line p-3">
                <SignInTerminal
                  key={signing.tool}
                  signIn={{ program: "sign-in", profile: profile.id, tool: signing.tool }}
                  onDone={() => {
                    statuses.ask(profile.id, true);
                  }}
                  onClose={() => {
                    setSigning(null);
                  }}
                  onAskLink={onAskLink}
                  notify={notify}
                />
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

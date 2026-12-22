import type { UpdateFailure, UpdateState } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { CommandButton } from "../commands/commands-context.tsx";
import { Button } from "../ui/button.tsx";
import { Segmented } from "../ui/segmented.tsx";
import type { Notify } from "../ui/toast.tsx";
import { releaseAddress } from "./use-updates.ts";

interface UpdatesSectionProps {
  state: UpdateState;
  checks: boolean;
  onChecks: (on: boolean) => void;
  onLink: (address: string, description: string) => void;
  notify: Notify;
}

const switches = [
  { value: "on", label: "On", testId: "settings-updates-on" },
  { value: "off", label: "Off", testId: "settings-updates-off" },
] as const;

function why(failure: UpdateFailure, checks: boolean): string {
  const later = checks ? "It tries again later." : "Check again later.";
  switch (failure) {
    case "offline":
      return `It looks offline. ${later}`;
    case "checksum":
      return "The download didn't match its checksum, so Satellite left it alone.";
    case "read-only":
      return "Move Satellite to your Applications folder, then open it from there.";
    case "other":
      return later;
  }
}

function sentence(state: UpdateState, checks: boolean): string {
  switch (state.phase) {
    case "unavailable":
      return "This build of Satellite doesn't update itself.";
    case "unchecked":
      return checks
        ? `Satellite ${satelliteVersion} checks a minute after it starts.`
        : `Satellite ${satelliteVersion} checks only when you ask.`;
    case "checking":
      return "Checking for updates…";
    case "current":
      return `Satellite ${satelliteVersion} is up to date.`;
    case "downloading":
      return `Downloading Satellite ${state.version}…`;
    case "ready":
      return `Satellite ${state.version} is ready and installs when you quit.`;
    case "failed":
      return `Satellite couldn't update. ${why(state.failure, checks)}`;
  }
}

export function UpdatesSection({ state, checks, onChecks, onLink, notify }: UpdatesSectionProps) {
  const version =
    state.phase === "downloading" || state.phase === "ready" ? state.version : undefined;
  const checkNow = async () => {
    const answer = await invoke("updates.check", {});
    if (!answer.ok) notify(answer.error.message, "error");
  };
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-[180px] flex-1 flex-col gap-1">
          <p className="text-[13px] text-fg">Check for updates automatically</p>
          <p className="text-[12px] text-dim">
            A minute after Satellite starts and every 4 hours. A new version downloads quietly and
            installs when you quit or restart.
          </p>
        </div>
        <Segmented
          label="Check for updates automatically"
          value={checks ? "on" : "off"}
          options={switches}
          onChange={(value) => {
            onChecks(value === "on");
          }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-[180px] flex-1 flex-col gap-1">
          <p className="text-[13px] text-fg">Status</p>
          <p data-testid="settings-update-state" role="status" className="text-[12px] text-dim">
            {sentence(state, checks)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {version !== undefined && (
            <Button
              variant="secondary"
              size="small"
              onClick={() => {
                onLink(releaseAddress(version), `The release notes of Satellite ${version}.`);
              }}
              testId="settings-update-notes"
            >
              {`What's new in ${version}`}
            </Button>
          )}
          {state.phase === "ready" ? (
            <CommandButton
              command="updates.restart"
              variant="secondary"
              size="small"
              testId="settings-update-restart"
            />
          ) : (
            <Button
              variant="secondary"
              size="small"
              onClick={() => void checkNow()}
              disabled={
                state.phase === "unavailable" ||
                state.phase === "checking" ||
                state.phase === "downloading"
              }
              testId="settings-update-check"
            >
              Check now
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

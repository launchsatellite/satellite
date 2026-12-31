import type { ReactNode } from "react";
import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { ageReadout } from "../processes/process-words.ts";
import { panelHeaderId } from "../rail/rail-panels.ts";
import { Button } from "../ui/button.tsx";
import { focusOnLeave } from "../ui/focus-on-leave.ts";
import { useSharedNow } from "../ui/shared-now.ts";
import { copyActs, deletionSentence, isDeleted, stateNames, type CopyAct } from "./cloud-words.ts";

function Fact({ name, value, testId }: { name: string; value: string; testId: string }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <dt className="text-[12.5px] text-fg2">{name}</dt>
      <dd
        data-testid={testId}
        className="flex-none font-pixel text-[11px] text-dim uppercase tabular-nums"
      >
        {value}
      </dd>
    </div>
  );
}

export function CloudSummary({ copy }: { copy: CloudCopyView }) {
  return (
    <span className="truncate">
      {copy.state === "on"
        ? `On, sleeps when quiet for ${copy.quiet}`
        : isDeleted(copy)
          ? "Deleted"
          : copy.state === "failed" && copy.step !== null
            ? "Couldn't be made"
            : stateNames[copy.state]}
    </span>
  );
}

export function CloudPanel({
  copy,
  onAct,
  onKeep,
  held = false,
  onSettings,
  settings,
}: {
  copy: CloudCopyView;
  onAct: (act: CopyAct) => void;
  onKeep: (() => void) | undefined;
  held?: boolean;
  onSettings: (() => void) | undefined;
  settings: ReactNode;
}) {
  const now = useSharedNow();
  const acts = copyActs(copy);
  const deletion = deletionSentence(copy, now);
  return (
    <div className="flex flex-col gap-3 px-3">
      {copy.problem !== null && (
        <p
          data-testid="cloud-panel-problem"
          className={`text-[13px] break-words ${copy.state === "failed" ? "text-sigfg" : "text-fg2"}`}
        >
          {visibleText(copy.problem)}
        </p>
      )}
      {deletion !== null && (
        <p data-testid="cloud-panel-deletion" className="text-[13px] break-words text-fg2">
          {deletion}
        </p>
      )}
      <dl>
        {copy.state === "on" && copy.since > 0 && (
          <Fact
            name="On for"
            value={ageReadout(Math.max(0, now - copy.since))}
            testId="cloud-panel-on"
          />
        )}
        <Fact
          name="Size"
          value={`${String(copy.size)} vCPU · ${String(copy.size * 2)} GB`}
          testId="cloud-panel-size"
        />
        {copy.stopsAt !== null && (
          <Fact
            name="Stops at the latest"
            value={copy.stopsAt > now ? `In ${ageReadout(copy.stopsAt - now)}` : "Soon"}
            testId="cloud-panel-stops"
          />
        )}
      </dl>
      {(acts.length > 0 || onSettings !== undefined) && (
        <div className="flex flex-wrap gap-2">
          {acts.map((one) => (
            <Button
              key={one.act}
              variant="secondary"
              size="small"
              testId={`cloud-panel-${one.act}`}
              onClick={() => {
                onAct(one);
              }}
            >
              {one.name}
            </Button>
          ))}
          {onKeep !== undefined && deletion !== null && !isDeleted(copy) && (
            <span
              ref={focusOnLeave(() => document.getElementById(panelHeaderId("cloud")))}
              className="contents"
            >
              <Button variant="secondary" size="small" testId="cloud-panel-keep" onClick={onKeep}>
                Keep
              </Button>
            </span>
          )}
          {onSettings !== undefined && (
            <Button
              variant="secondary"
              size="small"
              testId="cloud-panel-settings"
              disabled={held}
              onClick={onSettings}
            >
              Settings
            </Button>
          )}
        </div>
      )}
      {settings}
    </div>
  );
}

import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { ageReadout } from "../processes/process-words.ts";
import { Button } from "../ui/button.tsx";
import { useSharedNow } from "../ui/shared-now.ts";
import { copyActs, stateNames, type CopyAct } from "./cloud-words.ts";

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
        : copy.state === "failed" && copy.step !== null
          ? "Couldn't be made"
          : stateNames[copy.state]}
    </span>
  );
}

export function CloudPanel({
  copy,
  onAct,
  onSettings,
}: {
  copy: CloudCopyView;
  onAct: (act: CopyAct) => void;
  onSettings: (() => void) | undefined;
}) {
  const now = useSharedNow();
  const acts = copyActs(copy);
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
          {onSettings !== undefined && (
            <Button
              variant="secondary"
              size="small"
              testId="cloud-panel-settings"
              onClick={onSettings}
            >
              Settings
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

import { Fragment, useEffect, useState } from "react";
import type { ProcessRow } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { stopKey } from "./use-processes.ts";
import {
  ageReadout,
  ageWords,
  detachedSentence,
  moreSentence,
  portLabel,
} from "./process-words.ts";

interface RunningPanelProps {
  rows: readonly ProcessRow[];
  more: number;
  inCopy: boolean;
  sessionName: (terminalId: string) => string | undefined;
  stopping: ReadonlySet<string>;
  problem: string | null;
  onStop: (row: ProcessRow) => void;
  onPort: (url: string) => void;
}

const note = "text-[12px] text-dim";
const separatorEnd = /(?<=[^\s/\\][/\\])(?=[^/\\])/;

function Row({
  row,
  index,
  now,
  name,
  inCopy,
  stopping,
  busy,
  onStop,
  onPort,
}: {
  row: ProcessRow;
  index: number;
  now: number;
  name: string | undefined;
  inCopy: boolean;
  stopping: boolean;
  busy: boolean;
  onStop: () => void;
  onPort: (url: string) => void;
}) {
  const testId = `process-row-${String(index)}`;
  const command = visibleText(row.command);
  const shown = `${command}${row.cut ? "…" : ""}`;
  const age = now - row.started;
  return (
    <li
      data-testid={testId}
      data-pid={row.pid}
      className="flex items-start gap-3 border-b border-line py-2 first:pt-0 last:border-b-0 last:pb-0"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Tooltip text={shown}>
          <p
            data-testid={`${testId}-command`}
            className="font-mono text-[12px] [overflow-wrap:anywhere] text-fg"
          >
            {command.split(separatorEnd).map((part, position) => (
              <Fragment key={position}>
                {position > 0 && <wbr />}
                {part}
              </Fragment>
            ))}
            {row.cut ? "…" : ""}
          </p>
        </Tooltip>
        <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${note}`}>
          <span data-testid={`${testId}-session`} className="min-w-0 wrap-anywhere">
            {name === undefined ? "A session" : visibleText(name)}
          </span>
          <span data-testid={`${testId}-age`}>
            <span className="sr-only">Running for {ageWords(age)}</span>
            <span aria-hidden="true" className="font-pixel uppercase tabular-nums">
              {ageReadout(age)}
            </span>
          </span>
          {row.ports.map(({ port, url }) =>
            url === null ? (
              <Tooltip key={port} text={portLabel(port, false, inCopy)}>
                <span data-testid={`${testId}-port-${String(port)}`} data-link="false">
                  <span className="sr-only">{portLabel(port, false, inCopy)}</span>
                  <span aria-hidden="true" className="font-pixel text-dim">
                    :{port}
                  </span>
                </span>
              </Tooltip>
            ) : (
              <Button
                key={port}
                variant="link"
                testId={`${testId}-port-${String(port)}`}
                data-link="true"
                label={portLabel(port, true, inCopy)}
                tooltip={portLabel(port, true, inCopy)}
                onClick={() => {
                  onPort(url);
                }}
                className="font-pixel"
              >
                :{port}
              </Button>
            ),
          )}
        </p>
      </div>
      <Button
        variant="secondary"
        size="small"
        testId={`${testId}-stop`}
        disabled={busy}
        onClick={onStop}
      >
        {stopping ? (
          "Stopping…"
        ) : (
          <>
            Stop<span className="sr-only"> {command}</span>
          </>
        )}
      </Button>
    </li>
  );
}

export function RunningSummary({ rows }: { rows: readonly ProcessRow[] }) {
  const port = rows.flatMap((row) => row.ports)[0]?.port;
  if (rows.length === 0) return <>Couldn&apos;t stop it</>;
  return port === undefined ? <>No port</> : <span className="font-pixel">:{port}</span>;
}

export function RunningPanel({
  rows,
  more,
  inCopy,
  sessionName,
  stopping,
  problem,
  onStop,
  onPort,
}: RunningPanelProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return (
    <div className="flex flex-col gap-2 px-3">
      {rows.length > 0 && (
        <ul aria-label="Running processes" className="flex flex-col">
          {rows.map((row, index) => (
            <Row
              inCopy={inCopy}
              key={stopKey(row)}
              row={row}
              index={index}
              now={now}
              name={sessionName(row.session)}
              stopping={stopping.has(stopKey(row))}
              busy={stopping.size > 0}
              onStop={() => {
                onStop(row);
              }}
              onPort={onPort}
            />
          ))}
        </ul>
      )}
      {problem !== null && (
        <p data-testid="processes-problem" role="alert" className={note}>
          {problem}
        </p>
      )}
      {more > 0 && (
        <p data-testid="processes-more" className={note}>
          {moreSentence(more)}
        </p>
      )}
      <p data-testid="processes-note" className={note}>
        {detachedSentence}
      </p>
    </div>
  );
}

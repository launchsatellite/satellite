import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountStatus, BridgeResponse } from "../../shared/bridge-contract.ts";
import { ghTooOldToSignIn, type ProfileTool } from "../../shared/profiles.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { VisibleName } from "../ui/visible-name.tsx";

type StatusAnswer = BridgeResponse<"profiles.status">;
export type Asked = StatusAnswer | "failed" | undefined;
type PartAsked = AccountStatus | "failed" | undefined;
type Commits = StatusAnswer["commits"];

export const toolNames: Readonly<Record<ProfileTool, string>> = {
  claude: "Claude Code",
  codex: "Codex",
  gh: "GitHub",
};
export const sameAsYours = "Same as your setup";
const yours = "yours";

export function useStatuses(ids: readonly (string | null)[]): {
  of: (id: string | null) => Asked;
  ask: (id: string | null, fresh?: boolean) => void;
} {
  const [answers, setAnswers] = useState<ReadonlyMap<string, StatusAnswer | "failed">>(new Map());
  const latest = useRef(new Map<string, number>());
  const ask = useCallback((id: string | null, fresh = false) => {
    const key = id ?? yours;
    const mine = (latest.current.get(key) ?? 0) + 1;
    latest.current.set(key, mine);
    setAnswers((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
    void invoke("profiles.status", { id, fresh }).then((result) => {
      if (latest.current.get(key) !== mine) return;
      setAnswers((current) => new Map(current).set(key, result.ok ? result.value : "failed"));
    });
  }, []);
  const joined = ids.map((id) => id ?? yours).join(" ");
  useEffect(() => {
    for (const key of joined.split(" ")) {
      if (key === "" || latest.current.has(key)) continue;
      ask(key === yours ? null : key);
    }
  }, [joined, ask]);
  const of = useCallback((id: string | null) => answers.get(id ?? yours), [answers]);
  return { of, ask };
}

export function Path({ shown, full }: { shown: string; full: string }) {
  return (
    <Tooltip text={shown === full ? undefined : visibleText(full)}>
      <span
        dir="ltr"
        className="block w-fit max-w-full font-mono text-[11.5px] break-all text-dim [unicode-bidi:isolate]"
      >
        <VisibleName text={shown} />
      </span>
    </Tooltip>
  );
}

export function Line({
  name,
  testId,
  top = false,
  children,
  end,
}: {
  name: string;
  testId?: string;
  top?: boolean;
  children: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className={`grid min-h-11 grid-cols-[120px_minmax(0,1fr)_auto] gap-3 border-t border-line px-[14px] py-[6px] text-[12.5px] first:border-t-0 ${top ? "items-start py-3" : "items-center"}`}
    >
      <span className={`text-dim ${top ? "pt-[5px]" : ""}`}>{name}</span>
      <div className="min-w-0 text-fg">{children}</div>
      <div className="flex items-center justify-end gap-2">{end}</div>
    </div>
  );
}

export function accountText(status: AccountStatus): string | null {
  if (status.state !== "signed-in") return null;
  const words = [status.account, status.detail].filter((word) => word !== null);
  return words.length === 0 ? null : words.join(" · ");
}

export interface Folder {
  shown: string;
  full: string;
}

function folderOf(status: AccountStatus): Folder | null {
  if (!("folder" in status) || status.folder === null) return null;
  return { full: status.folder, shown: status.shown ?? status.folder };
}

export function AccountValue({ status, fallback }: { status: PartAsked; fallback: Folder | null }) {
  const part = status === undefined || status === "failed" ? undefined : status;
  const account = part === undefined ? null : accountText(part);
  const folder = (part === undefined ? null : folderOf(part)) ?? fallback;
  if (part?.state === "missing") return <span className="text-dim">Not installed here</span>;
  return (
    <>
      {part?.state === "needs-update" && (
        <span className="block break-words text-fg2">{ghTooOldToSignIn}</span>
      )}
      {account !== null && (
        <span className="block break-words">
          <VisibleName text={account} />
        </span>
      )}
      {folder !== null && <Path shown={folder.shown} full={folder.full} />}
    </>
  );
}

const stateWords: Readonly<Record<Exclude<AccountStatus["state"], "same">, string>> = {
  "signed-in": "Signed in",
  "signed-out": "Signed out",
  missing: "Not installed",
  "needs-update": "Needs an update",
  unknown: "Couldn't tell",
};

export function AccountState({ status, testId }: { status: PartAsked; testId: string }) {
  if (status === undefined) {
    return (
      <span data-testid={testId} data-state="checking" className="text-[12px] text-dim">
        Checking…
      </span>
    );
  }
  const state = status === "failed" ? "unknown" : status.state;
  if (state === "same") return null;
  return (
    <span
      data-testid={testId}
      data-state={state}
      className="inline-flex items-center gap-[6px] text-[12px] whitespace-nowrap text-fg2"
    >
      <StatusPixel state={state === "signed-in" ? "ready" : "idle"} size={6} />
      {stateWords[state]}
    </span>
  );
}

export function partOf(answer: Asked, tool: ProfileTool): PartAsked {
  return answer === undefined || answer === "failed" ? answer : answer[tool];
}

export function SignInButton({
  tool,
  disabled = false,
  onSignIn,
  testId,
}: {
  tool: ProfileTool;
  disabled?: boolean;
  onSignIn: () => void;
  testId: string;
}) {
  return (
    <Button
      variant="secondary"
      size="small"
      label={`Sign in to ${toolNames[tool]}`}
      disabled={disabled}
      onClick={onSignIn}
      testId={testId}
    >
      Sign in
    </Button>
  );
}

export function CommitsValue({ commits, mine }: { commits: Commits; mine: boolean }) {
  return (
    <>
      {commits === null ? (
        <span className="block text-dim">{mine ? "Not set" : sameAsYours}</span>
      ) : (
        <span className="block break-words">
          <VisibleName text={`${commits.name} <${commits.email}>`} />
        </span>
      )}
      {mine && <span className="block text-[11.5px] text-dim">From your git config</span>}
    </>
  );
}

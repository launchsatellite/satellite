import { useEffect, useRef, useState, type ReactNode } from "react";
import type {
  BridgeResult,
  CloudAccount,
  CloudTeam,
  InstallFix,
} from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { Select } from "../ui/select.tsx";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import type { Notify } from "../ui/toast.tsx";

type Ask = (call: () => Promise<BridgeResult<unknown>>) => void;

const note = "text-[12px] text-dim";
const project = <span className="whitespace-nowrap">satellite-cloud</span>;
const planNames = { hobby: "Hobby", pro: "Pro", enterprise: "Enterprise" } as const;
const planLimits = {
  hobby:
    "Each session stops after 45 minutes and wakes with every file when you open it. Pro runs up to 24 hours. Vercel keeps Hobby for personal projects.",
  pro: "A session runs up to 24 hours, then wakes with every file when you open it.",
  enterprise: "A session runs up to 24 hours, then wakes with every file when you open it.",
} as const;

function keptIn(): string {
  if (navigator.userAgent.includes("Mac")) return "this Mac's Keychain";
  return navigator.userAgent.includes("Windows") ? "Windows Credential Manager" : "your keyring";
}

function listed(names: readonly string[], more: number): string {
  const all = more === 0 ? names : [...names, more === 1 ? "1 other" : `${String(more)} others`];
  return new Intl.ListFormat("en-GB", { type: "conjunction" }).format(all);
}

function Row({
  name,
  detail,
  pixel,
  icon,
  testId,
  children,
}: {
  name: string;
  detail?: ReactNode;
  pixel?: PixelState;
  icon?: ReactNode;
  testId?: string;
  children?: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0"
    >
      <div className="flex min-w-[220px] flex-1 items-center gap-3">
        {pixel !== undefined && <StatusPixel state={pixel} />}
        {icon}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-[13px] break-words text-fg">{name}</p>
          {detail !== undefined && <div className={`${note} break-words`}>{detail}</div>}
        </div>
      </div>
      {children !== undefined && <div className="flex items-center gap-3">{children}</div>}
    </div>
  );
}

function Fix({ lead, fix }: { lead: string; fix: InstallFix }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p>{lead}</p>
      <code className="rounded-[6px] border border-ctl bg-side px-2 py-1 font-mono text-[12px] break-words text-fg select-all">
        {fix.text}
      </code>
    </div>
  );
}

function SignOut({ busy, ask }: { busy: boolean; ask: Ask }) {
  return (
    <Button
      variant="ghost"
      size="small"
      disabled={busy}
      testId="cloud-sign-out"
      onClick={() => {
        ask(() => invoke("cloud.sign-out", {}));
      }}
    >
      Sign out
    </Button>
  );
}

function People({
  team,
  pick,
  busy,
  ask,
}: {
  team: CloudTeam;
  pick: boolean;
  busy: boolean;
  ask: Ask;
}) {
  const count = team.others.length + team.more;
  if (count === 0) {
    return (
      <Row
        testId="cloud-people"
        pixel="ready"
        name={`Only you are on ${team.name}`}
        detail="Nobody else can open your sandboxes or your web app."
      />
    );
  }
  const who = listed(team.others, team.more);
  return (
    <Row
      testId="cloud-people"
      pixel={team.trusted ? "idle" : "needs-you"}
      name={
        count === 1 ? `1 other is on ${team.name}` : `${String(count)} others are on ${team.name}`
      }
      detail={
        team.trusted
          ? `${who} can open your sandboxes and the web app, and you chose to use this team anyway.`
          : `${who} could open your sandboxes and the web app, and use the Claude and GitHub sign-ins inside. For work, ask for a team of your own.${team.people === null ? " Satellite couldn't read everyone on it, so it can't use this team." : ""}${pick ? " You can pick another team above." : ""}`
      }
    >
      {!team.trusted && team.people !== null && (
        <Button
          variant="secondary"
          size="small"
          testId="cloud-trust"
          disabled={busy}
          onClick={() => {
            ask(() => invoke("cloud.team", { team: team.id, people: team.people }));
          }}
        >
          {`Use ${team.name} anyway`}
        </Button>
      )}
    </Row>
  );
}

function Connected({
  account,
  busy,
  ask,
}: {
  account: Extract<CloudAccount, { state: "connected" }>;
  busy: boolean;
  ask: Ask;
}) {
  const { team, teams } = account;
  return (
    <>
      <Row
        testId="cloud-connected"
        pixel="ready"
        name={`Connected as ${account.account}`}
        detail={
          <>
            {`Signed in through Vercel's command, kept in ${keptIn()}. It covers your whole Vercel account, and Satellite uses only `}
            {project}.
          </>
        }
      >
        <SignOut busy={busy} ask={ask} />
      </Row>
      <Row
        name="Team"
        detail={
          teams.length === 0
            ? "This account has no team yet. Make one on vercel.com, then open Settings again."
            : (account.problem ?? (
                <>Your sandboxes and the web app live here, in the project {project}.</>
              ))
        }
      >
        {teams.length > 0 && (
          <Select
            label="Team"
            testId="cloud-team"
            disabled={busy}
            value={team?.id ?? ""}
            options={[
              ...(team === null ? [{ value: "", label: "Pick a team" }] : []),
              ...teams.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={(id) => {
              if (id !== "") ask(() => invoke("cloud.team", { team: id, people: null }));
            }}
            className="max-w-[220px] min-w-[150px]"
          />
        )}
      </Row>
      {team !== null && (
        <>
          <People team={team} pick={teams.length > 1} busy={busy} ask={ask} />
          {team.plan !== null && (
            <Row
              testId="cloud-plan"
              name={`${team.name} is on ${planNames[team.plan]}`}
              detail={planLimits[team.plan]}
            />
          )}
        </>
      )}
    </>
  );
}

function VercelCard({ account, busy, ask }: { account: CloudAccount; busy: boolean; ask: Ask }) {
  const again = (
    <Button
      variant="secondary"
      size="small"
      disabled={busy}
      testId="cloud-again"
      onClick={() => {
        ask(() => invoke("cloud.state", {}));
      }}
    >
      Check again
    </Button>
  );
  switch (account.state) {
    case "reading":
      return <Row pixel="idle" name="Checking Vercel" />;
    case "missing":
      return (
        <Row
          testId="cloud-missing"
          pixel="needs-you"
          name="Vercel's command isn't here yet"
          detail={<Fix lead="Run this in a terminal, then check again." fix={account.fix} />}
        >
          {again}
        </Row>
      );
    case "too-old":
      return (
        <Row
          testId="cloud-too-old"
          pixel="needs-you"
          name="Vercel's command needs an update"
          detail={
            <Fix
              lead={`${account.version} found. From ${account.minimum} on it can keep your sign-in safely, so run this in a terminal and check again.`}
              fix={account.fix}
            />
          }
        >
          {again}
        </Row>
      );
    case "broken":
      return (
        <Row
          testId="cloud-broken"
          pixel="needs-you"
          name="Vercel's command doesn't run"
          detail="It is installed, but Satellite couldn't start it. Run vercel --version in a terminal to see why."
        >
          {again}
        </Row>
      );
    case "unread":
      return (
        <Row
          testId="cloud-unread"
          pixel="needs-you"
          name="Satellite couldn't read your Vercel account"
          detail={account.problem}
        >
          {again}
          <SignOut busy={busy} ask={ask} />
        </Row>
      );
    case "signed-out":
      return (
        <Row
          testId="cloud-signed-out"
          icon={<Icon name="cloud" />}
          name="Run projects in the cloud"
          detail={
            account.problem ??
            "Each cloud copy is a sandbox in your own Vercel account, billed by Vercel. Agents keep working when this computer sleeps."
          }
        >
          <Button
            variant="primary"
            disabled={busy}
            testId="cloud-connect"
            onClick={() => {
              ask(() => invoke("cloud.connect", {}));
            }}
          >
            Connect Vercel
          </Button>
        </Row>
      );
    case "signing-in": {
      const cancel = (
        <Button
          variant="secondary"
          size="small"
          testId="cloud-cancel"
          onClick={() => {
            ask(() => invoke("cloud.cancel", {}));
          }}
        >
          Cancel
        </Button>
      );
      if (account.code === null) {
        return (
          <Row pixel="working" name="Asking Vercel for a code">
            {cancel}
          </Row>
        );
      }
      return (
        <>
          <Row
            testId="cloud-code"
            name="Confirm this code on Vercel"
            detail={`Vercel opens in your browser. Its own command signs in and keeps it in ${keptIn()}.`}
          >
            <span
              data-testid="cloud-code-value"
              className="font-pixel text-[18px] text-fg select-all"
            >
              {account.code}
            </span>
            {cancel}
          </Row>
          <Row pixel="working" name="Waiting for Vercel">
            <Button
              variant="ghost"
              size="small"
              testId="cloud-open-again"
              onClick={() => {
                ask(() => invoke("cloud.connect", {}));
              }}
            >
              Open Vercel again
            </Button>
          </Row>
        </>
      );
    }
    case "connected":
      return <Connected account={account} busy={busy} ask={ask} />;
  }
}

export function CloudSection({ account, notify }: { account: CloudAccount; notify: Notify }) {
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    const focused = document.activeElement;
    if (asked.current && (focused === null || focused === document.body)) card.current?.focus();
  }, [account, busy]);
  const ask: Ask = (call) => {
    asked.current = true;
    setBusy(true);
    void call().then((answer) => {
      setBusy(false);
      if (!answer.ok) notify(answer.error.message, "error");
    });
  };
  return (
    <div className="flex flex-col gap-2">
      <h4 id="cloud-vercel-title" className="text-[11px] font-semibold text-dim">
        Vercel
      </h4>
      <div
        ref={card}
        tabIndex={-1}
        role="group"
        aria-labelledby="cloud-vercel-title"
        data-testid="cloud-vercel"
        aria-live="polite"
        className="overflow-hidden outline-none rounded-[10px] border border-line bg-raised"
      >
        <VercelCard account={account} busy={busy} ask={ask} />
      </div>
    </div>
  );
}

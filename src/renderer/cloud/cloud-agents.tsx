import { useEffect, useRef, useState } from "react";
import { agentNames } from "../../shared/agent-names.ts";
import {
  agentId,
  cloudRegion,
  type AgentId,
  type CloudRegion,
  type CloudView,
} from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { Select } from "../ui/select.tsx";
import type { Notify } from "../ui/toast.tsx";
import { SignInTerminal } from "../profiles/sign-in-terminal.tsx";
import { Row, type Ask } from "./cloud-card.tsx";

const regions: Record<CloudRegion, { name: string; offset: number }> = {
  iad1: { name: "Washington", offset: -5 },
  sfo1: { name: "San Francisco", offset: -8 },
  gru1: { name: "São Paulo", offset: -3 },
  lhr1: { name: "London", offset: 0 },
  fra1: { name: "Frankfurt", offset: 1 },
  bom1: { name: "Mumbai", offset: 5.5 },
  sin1: { name: "Singapore", offset: 8 },
  hnd1: { name: "Tokyo", offset: 9 },
  syd1: { name: "Sydney", offset: 10 },
};
const baseWords = {
  opening: "Waking the base sandbox",
  ended: "The terminal ended. New copies start with what you added.",
  stopped: "The connection to the base sandbox ended. What you added stays.",
};
const signIns: Record<AgentId, string> = {
  claude: "/login, your subscription or an API key",
  codex: "codex login",
  grok: "its own login",
};

function nearestRegion(): CloudRegion {
  const january = new Date(new Date().getFullYear(), 0, 1).getTimezoneOffset() / -60;
  const distance = (region: CloudRegion) => Math.abs(regions[region].offset - january);
  return cloudRegion.options.reduce((best, region) =>
    distance(region) < distance(best) ? region : best,
  );
}

function regionName(region: string): string {
  const known = cloudRegion.safeParse(region);
  return known.success ? regions[known.data].name : region;
}

function SetUp({
  region,
  onRegion,
  busy,
  ask,
}: {
  region: CloudRegion;
  onRegion: (region: CloudRegion) => void;
  busy: boolean;
  ask: Ask;
}) {
  return (
    <Row
      testId="cloud-base-none"
      name="Set up the base sandbox"
      detail="Every cloud copy starts from it, in the region you pick here. It comes with Claude Code and Codex, and no sign-in goes in it."
    >
      <Select
        label="Region"
        testId="cloud-region"
        disabled={busy}
        value={region}
        options={cloudRegion.options.map((value) => ({ value, label: regions[value].name }))}
        onChange={onRegion}
        className="min-w-[140px]"
      />
      <Button
        variant="primary"
        disabled={busy}
        testId="cloud-base-set-up"
        onClick={() => {
          ask(() => invoke("cloud.base", { region }));
        }}
      >
        Set up
      </Button>
    </Row>
  );
}

function AgentRow({
  agent,
  version,
  working,
  busy,
  ask,
}: {
  agent: AgentId;
  version: string | null;
  working: boolean;
  busy: boolean;
  ask: Ask;
}) {
  const detail =
    version === null
      ? "Not installed"
      : `${version} installed. Each copy signs in once with ${signIns[agent]}, and keeps it.`;
  return (
    <Row
      testId={`cloud-agent-${agent}`}
      pixel={working ? "working" : version === null ? "idle" : "ready"}
      name={agentNames[agent]}
      detail={working ? "Installing in the base sandbox" : detail}
    >
      <Button
        variant="secondary"
        size="small"
        disabled={busy}
        testId={`cloud-install-${agent}`}
        label={`${version === null ? "Install" : "Update"} ${agentNames[agent]}`}
        onClick={() => {
          ask(() => invoke("cloud.agent", { agent }));
        }}
      >
        {version === null ? "Install" : "Update"}
      </Button>
    </Row>
  );
}

interface CloudAgentsProps {
  view: CloudView;
  busy: boolean;
  ask: Ask;
  onAskLink: (address: string) => void;
  notify: Notify;
}

function BaseRow({
  region,
  working,
  busy,
  onAskLink,
  notify,
}: {
  region: string;
  working: CloudView["working"];
  busy: boolean;
  onAskLink: (address: string) => void;
  notify: Notify;
}) {
  const [open, setOpen] = useState(false);
  const terminal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) terminal.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <>
      <Row
        testId="cloud-base-region"
        name={`The base sandbox is in ${regionName(region)}`}
        detail={
          working === "terminal" && !open
            ? "Reading what it holds and putting it back to sleep"
            : "Every new cloud copy starts from it, in the same region, with everything you add to it. Open it to add your own agents and tools, for up to 15 minutes at a time, and don't sign in to anything there."
        }
      >
        {!open && (
          <Button
            variant="secondary"
            size="small"
            disabled={busy || working !== null}
            testId="cloud-base-open"
            onClick={() => {
              setOpen(true);
            }}
          >
            Open the base sandbox
          </Button>
        )}
      </Row>
      {open && (
        <div ref={terminal} className="border-t border-line px-4 py-3">
          <SignInTerminal
            signIn={{ program: "cloud-base" }}
            words={baseWords}
            onDone={() => undefined}
            onClose={() => {
              setOpen(false);
            }}
            onAskLink={onAskLink}
            notify={notify}
          />
        </div>
      )}
    </>
  );
}

export function CloudAgents({ view, busy, ask, onAskLink, notify }: CloudAgentsProps) {
  const { base, problem, working } = view;
  const [region, setRegion] = useState(nearestRegion);
  const failed = problem !== null && problem.job !== "web" && (
    <Row
      testId="cloud-base-problem"
      pixel="needs-you"
      name="That didn't finish"
      detail={problem.text}
    />
  );
  if (working === "base") {
    return (
      <Row
        pixel="working"
        name="Setting up the base sandbox"
        detail="This usually takes less than a minute. You can leave Settings."
      />
    );
  }
  switch (base.state) {
    case "closed":
      return (
        <Row name="Opens once Vercel is connected, with a team only you are on or one you chose to use anyway." />
      );
    case "reading":
      return <Row pixel="idle" name="Checking the base sandbox" />;
    case "unread":
      return (
        <Row
          testId="cloud-base-unread"
          pixel="needs-you"
          name="Satellite couldn't read the base sandbox"
          detail={base.problem}
        >
          <Button
            variant="secondary"
            size="small"
            disabled={busy}
            testId="cloud-base-again"
            onClick={() => {
              ask(() => invoke("cloud.state", { look: true }));
            }}
          >
            Check again
          </Button>
        </Row>
      );
    case "none":
      return (
        <>
          <SetUp region={region} onRegion={setRegion} busy={busy || working !== null} ask={ask} />
          {failed}
        </>
      );
    case "ready":
      return (
        <>
          {agentId.options.map((agent) => (
            <AgentRow
              key={agent}
              agent={agent}
              version={base.agents[agent]}
              working={working === agent}
              busy={busy || working !== null}
              ask={ask}
            />
          ))}
          {failed}
          <BaseRow
            region={base.region}
            working={working}
            busy={busy}
            onAskLink={onAskLink}
            notify={notify}
          />
        </>
      );
  }
}

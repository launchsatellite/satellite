import { inDeck } from "../../shared/deck.ts";
import { placesWords } from "../deck/deck-view.ts";
import { useEffect, useState, type ReactNode } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { projectLabel, repeatedNames, shownParent } from "../../shared/project-names.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { ageReadout, ageWords } from "../processes/process-words.ts";
import { chipLook } from "../ui/chip.ts";
import { rowLook, rowRing } from "../ui/row-look.ts";
import { useProfiles } from "../profiles/use-profiles.tsx";
import { ProfileMark } from "../ui/profile-mark.tsx";
import { ProjectTile } from "../ui/project-tile.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { withUniqueTestIds } from "../ui/unique-test-ids.ts";
import { VisibleName, visibleLabel } from "../ui/visible-name.tsx";
import { AgentsViewChoice, type AgentsView } from "../board/board-tiles.tsx";
import { Page } from "../window/page.tsx";
import type { Frame } from "../window/top-row.tsx";
import { agentGroups, type AgentItem } from "./agent-list.ts";
import { AgentsFilter } from "./agents-filter.tsx";

interface AgentsPageProps {
  agents: readonly AgentItem[];
  every: readonly AgentItem[];
  projects: readonly ProjectView[];
  chosen: readonly string[];
  onFilter: (chosen: readonly string[]) => void;
  onOpen: (agent: AgentItem) => void;
  onView: (view: AgentsView) => void;
  onBack: () => void;
  frame: Frame;
  edges: { left: number; right: number };
  start: ReactNode;
}

function plural(count: number, one: string): string {
  return `${String(count)} ${one}${count === 1 ? "" : "s"}`;
}

function leadOf(agents: readonly AgentItem[], filtered: boolean): string {
  if (agents.length === 0) {
    return filtered
      ? "No agent session is open in what the filter shows."
      : "No agent session is open in any project.";
  }
  const needing = agents.filter((agent) => agent.group === "needs-you").length;
  const asking =
    needing === 0 ? "" : needing === 1 ? " 1 needs you." : ` ${String(needing)} need you.`;
  const where = placesWords(agents.map((agent) => agent.ref.projectId));
  return `${plural(agents.length, "session")} in ${where}.${asking}`;
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
}

interface Row {
  agent: AgentItem;
  testId: string;
}

const groupRank = new Map(agentGroups.map(({ group }, index) => [group, index]));

function AgentRow({ agent, testId, now, onOpen }: Row & { now: number; onOpen: () => void }) {
  const age = now - agent.since;
  const place = agent.parent === undefined ? agent.project : `${agent.project} · ${agent.parent}`;
  const under = inDeck(agent.ref.projectId) ? agent.session : `${place} · ${agent.session}`;
  const profile = useProfiles().profileOf(agent.ref.projectId);
  return (
    <li>
      <button
        type="button"
        data-testid={testId}
        onClick={onOpen}
        className={`grid h-12 w-full grid-cols-[8px_14px_minmax(0,1fr)_minmax(0,0.8fr)_72px_64px] items-center gap-3 px-3 text-left text-[13px] ${rowLook(false)} ${rowRing}`}
      >
        <StatusPixel state={agent.pixel} />
        <ProjectTile projectId={agent.ref.projectId} size={14} />
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-fg">{visibleLabel(agent.label)}</span>
            {profile !== undefined && (
              <ProfileMark name={profile.name} hue={profile.hue} testId={`${testId}-mark`} />
            )}
          </span>
          <span className="truncate text-[12px] text-dim">{visibleText(under)}</span>
        </span>
        <span className="truncate text-fg2">{agent.state}</span>
        <span>
          <span className={chipLook(agent.pullRequest === null ? "idle" : agent.pixel)}>
            {agent.pullRequest === null ? (
              "No PR"
            ) : (
              <span className="font-pixel">#{agent.pullRequest}</span>
            )}
          </span>
        </span>
        <span className="text-right font-pixel text-[12px] text-dim uppercase">
          <span className="sr-only">for {ageWords(age)}</span>
          <span aria-hidden="true">{ageReadout(age)}</span>
        </span>
      </button>
    </li>
  );
}

function sections(
  rows: readonly Row[],
  projects: readonly ProjectView[],
): { key: string; title: string; head: ReactNode; rows: readonly Row[] }[] {
  const shown = projects.filter((project) =>
    rows.some(({ agent }) => agent.ref.projectId === project.id),
  );
  if (shown.length < 2) {
    return agentGroups.map(({ group, title, pixel }) => {
      const listed = rows.filter((row) => row.agent.group === group);
      return {
        key: group,
        title,
        head: (
          <>
            <StatusPixel state={pixel} size={6} />
            {title}
            <span className="font-pixel uppercase">{listed.length}</span>
          </>
        ),
        rows: listed,
      };
    });
  }
  const repeated = repeatedNames(projects);
  return shown.map((project) => {
    const parent = shownParent(project, repeated);
    const listed = rows
      .filter((row) => row.agent.ref.projectId === project.id)
      .sort(
        (one, other) =>
          (groupRank.get(one.agent.group) ?? 0) - (groupRank.get(other.agent.group) ?? 0),
      );
    return {
      key: project.id,
      title: visibleText(projectLabel(project, repeated)),
      head: (
        <>
          <ProjectTile projectId={project.id} size={14} />
          <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
            <VisibleName text={project.name} />
          </span>
          {parent !== undefined && (
            <span
              dir="ltr"
              className="-ml-1 max-w-[240px] flex-none truncate [unicode-bidi:isolate]"
            >
              in <VisibleName text={parent} />
            </span>
          )}
          <span className="font-pixel uppercase">{listed.length}</span>
        </>
      ),
      rows: listed,
    };
  });
}

export function AgentsPage({
  agents,
  every,
  projects,
  chosen,
  onFilter,
  onOpen,
  onView,
  onBack,
  frame,
  edges,
  start,
}: AgentsPageProps) {
  const now = useNow();
  const rows = withUniqueTestIds(
    agents.map((agent) => ({ agent, testId: `agent-${agent.project}-${agent.testKey}` })),
  );
  const only = chosen.length === 1 ? projects.find(({ id }) => id === chosen[0]) : undefined;
  return (
    <Page
      parent={
        only === undefined
          ? undefined
          : {
              name: "Agents",
              tooltip: "Show the agents of every project",
              testId: "breadcrumb-agents",
              onOpen: () => {
                onFilter([]);
              },
            }
      }
      here={
        only === undefined ? (
          "Agents"
        ) : (
          <>
            <ProjectTile projectId={only.id} size={14} />
            <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
              <VisibleName text={only.name} />
            </span>
          </>
        )
      }
      title="Agents"
      lead={leadOf(agents, chosen.length > 0)}
      testId="agents-page"
      onBack={onBack}
      frame={frame}
      edges={edges}
      start={start}
      focusFirst="ul button"
      end={<AgentsViewChoice value="list" onChange={onView} />}
      bar={<AgentsFilter projects={projects} agents={every} chosen={chosen} onChange={onFilter} />}
    >
      {sections(rows, projects).map(({ key, title, head, rows: listed }) => {
        if (listed.length === 0) return null;
        return (
          <section key={key} aria-label={title} className="flex flex-col gap-1">
            <h3 className="flex min-w-0 items-center gap-2 px-2 pt-2 text-[12px] font-semibold text-dim">
              {head}
            </h3>
            <ul className="flex flex-col">
              {listed.map(({ agent, testId }) => (
                <AgentRow
                  key={agent.key}
                  agent={agent}
                  testId={testId}
                  now={now}
                  onOpen={() => {
                    onOpen(agent);
                  }}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </Page>
  );
}

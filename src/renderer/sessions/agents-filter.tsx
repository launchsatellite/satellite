import { inDeck } from "../../shared/deck.ts";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { projectLabel, repeatedNames, shownParent } from "../../shared/project-names.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { keyboardPlatform } from "../commands/shortcuts.ts";
import { useLooks } from "../looks/project-looks.tsx";
import { useProfiles } from "../profiles/use-profiles.tsx";
import { ProfileMark } from "../ui/profile-mark.tsx";
import { ProjectTile } from "../ui/project-tile.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { withUniqueTestIds } from "../ui/unique-test-ids.ts";
import { VisibleName } from "../ui/visible-name.tsx";
import type { AgentItem } from "./agent-list.ts";
import { mostUrgentPixel, pixelLabel } from "./session-pixel.ts";

interface AgentsFilterProps {
  projects: readonly ProjectView[];
  agents: readonly AgentItem[];
  chosen: readonly string[];
  onChange: (chosen: readonly string[]) => void;
}

const platform = keyboardPlatform();
const chipLook =
  "flex h-[26px] flex-none items-center gap-[7px] rounded-[7px] pr-[9px] text-[12px] font-semibold whitespace-nowrap hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-[color-mix(in_srgb,var(--tile-hue,var(--dim))_12%,transparent)] aria-pressed:text-fg aria-pressed:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--tile-hue,var(--dim))_40%,transparent)]";

function sessionsWord(count: number): string {
  return count === 1 ? "1 session" : `${String(count)} sessions`;
}

function adds(event: MouseEvent | KeyboardEvent): boolean {
  return platform === "mac" ? event.metaKey : event.ctrlKey;
}

export function filtered(chosen: readonly string[], projectId: string, adding: boolean): string[] {
  if (adding) {
    return chosen.includes(projectId)
      ? chosen.filter((id) => id !== projectId)
      : [...chosen, projectId];
  }
  return chosen.length === 1 && chosen[0] === projectId ? [] : [projectId];
}

function Chip({
  on,
  label,
  testId,
  hue,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  testId: string;
  hue?: string;
  onClick: (adding: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      data-testid={testId}
      data-hue={hue}
      data-takes-enter=""
      onClick={(event) => {
        onClick(adds(event));
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !adds(event)) return;
        event.preventDefault();
        onClick(true);
      }}
      className={`${chipLook} ${hue === undefined ? "pl-[10px]" : "pl-[5px]"} ${on ? "" : "text-fg2"}`}
    >
      {children}
    </button>
  );
}

export function AgentsFilter({ projects, agents, chosen, onChange }: AgentsFilterProps) {
  const { faceOf } = useLooks();
  const { profileOf } = useProfiles();
  const repeated = repeatedNames(projects);
  const chips = withUniqueTestIds(
    projects.flatMap((project) => {
      const here = agents.filter((agent) => agent.ref.projectId === project.id);
      if (here.length === 0 && !chosen.includes(project.id)) return [];
      return [
        {
          project,
          count: here.length,
          pixel: mostUrgentPixel(here.map((agent) => agent.pixel)),
          testId: `filter-${project.name}`,
        },
      ];
    }),
  );
  return (
    <div
      role="group"
      aria-label="Projects shown"
      data-testid="agents-filter"
      data-keeps-focus=""
      className="flex h-[42px] flex-none items-center gap-[6px] overflow-x-auto border-b border-line px-3"
    >
      <Chip
        on={chosen.length === 0}
        label={`All, ${sessionsWord(agents.length)}`}
        testId="filter-all"
        onClick={() => {
          onChange([]);
        }}
      >
        All
        <span className="font-pixel text-[11px] font-normal text-dim">{agents.length}</span>
      </Chip>
      {chips.map(({ project, count, pixel, testId }) => {
        const state = pixel === "idle" ? undefined : pixelLabel(pixel);
        const profile = profileOf(project.id);
        const parent = shownParent(project, repeated);
        return (
          <Chip
            key={project.id}
            on={chosen.includes(project.id)}
            label={[
              inDeck(project.id) ? "The Deck" : visibleText(projectLabel(project, repeated)),
              profile === undefined ? undefined : visibleText(profile.name),
              sessionsWord(count),
              state,
            ]
              .filter((part) => part !== undefined)
              .join(", ")}
            testId={testId}
            hue={faceOf(project.id)?.hue}
            onClick={(adding) => {
              onChange(filtered(chosen, project.id, adding));
            }}
          >
            <ProjectTile projectId={project.id} size={14} />
            <span dir="ltr" className="max-w-[160px] truncate [unicode-bidi:isolate]">
              <VisibleName text={project.name} />
            </span>
            {parent !== undefined && (
              <span
                dir="ltr"
                className="-ml-[3px] max-w-[120px] truncate font-medium text-dim [unicode-bidi:isolate]"
              >
                in <VisibleName text={parent} />
              </span>
            )}
            {profile !== undefined && (
              <ProfileMark name={profile.name} hue={profile.hue} testId={`${testId}-mark`} />
            )}
            {pixel !== "idle" && <StatusPixel state={pixel} size={6} />}
            <span className="font-pixel text-[11px] font-normal text-dim">{count}</span>
          </Chip>
        );
      })}
      {chips.length > 1 && (
        <span className="ml-auto flex-none pl-2 text-[12px] text-dim">
          {platform === "mac" ? "⌘" : "Ctrl"} click adds a project
        </span>
      )}
    </div>
  );
}

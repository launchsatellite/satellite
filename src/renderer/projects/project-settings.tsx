import { useState, type ReactNode } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import {
  defaultHue,
  glyphSeedLimit,
  projectHues,
  type ProjectHue,
} from "../../shared/project-glyph.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { defaultFace, useLooks, type ProjectFace } from "../looks/project-looks.tsx";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { Glyph, TileFace } from "../ui/project-tile.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { Page } from "../window/page.tsx";
import type { Frame } from "../window/top-row.tsx";

type IconMode = "glyph" | "image";

interface ProjectSettingsProps {
  project: ProjectView;
  sessions: number;
  onShowAgents: () => void;
  onRemove: () => void;
  onBack: () => void;
  frame: Frame;
  edges: { left: number; right: number };
  start: ReactNode;
}

const shownGlyphs = 6;
const modes = [
  { value: "glyph", label: "Glyph", testId: "look-mode-glyph" },
  { value: "image", label: "Image", testId: "look-mode-image" },
] as const;
const hueNames: Record<ProjectHue, string> = {
  sky: "Sky",
  teal: "Teal",
  mint: "Mint",
  amber: "Amber",
  rose: "Rose",
  sand: "Sand",
  steel: "Steel",
};
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const states = {
  folder: "Its folder isn't where it was",
  repository: "Its folder isn't a git repository anymore",
};

function workspacesWords(project: ProjectView): string {
  const others = project.workspaces.filter(({ key }) => key !== "main");
  const outside = others.filter((workspace) => workspace.outside).length;
  if (others.length === 0) return "None besides main";
  if (outside === others.length) return `${String(outside)} made elsewhere`;
  const own = `${String(others.length - outside)} in Satellite's worktrees`;
  return outside === 0 ? own : `${own}, ${String(outside)} made elsewhere`;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="font-display text-[15px] leading-5 font-bold tracking-[-0.02em]">{title}</h3>
      {children}
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="text-[12px] text-dim">{children}</p>;
}

function firstShown(seed: number): number {
  return Math.min(seed, glyphSeedLimit - shownGlyphs + 1);
}

function GlyphPane({
  face,
  onSave,
}: {
  face: ProjectFace;
  onSave: (hue: ProjectHue, seed: number) => void;
}) {
  const [start, setStart] = useState(firstShown(face.seed));
  const seeds = Array.from({ length: shownGlyphs }, (_, at) => start + at);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <Label>Colour</Label>
      <div role="group" aria-label="Colour" className="flex flex-wrap gap-2">
        {projectHues.map((hue) => (
          <button
            key={hue}
            type="button"
            data-hue={hue}
            data-testid={`look-hue-${hue}`}
            aria-label={hueNames[hue]}
            aria-pressed={face.hue === hue}
            onClick={() => {
              onSave(hue, face.seed);
            }}
            className={`size-6 rounded-[6px] bg-(--tile-hue) ${face.hue === hue ? "shadow-[0_0_0_2px_var(--raised),0_0_0_4px_var(--tile-hue)]" : ""} ${focusRing}`}
          />
        ))}
      </div>
      <Label>Glyph</Label>
      <div
        role="group"
        aria-label="Glyph"
        data-hue={face.hue}
        className="grid grid-cols-[repeat(6,40px)] gap-[6px] text-(--tile-ink)"
      >
        {seeds.map((seed, at) => (
          <button
            key={seed}
            type="button"
            data-testid={`look-glyph-${String(at)}`}
            aria-label={`Glyph ${String(at + 1)}`}
            aria-pressed={face.seed === seed}
            onClick={() => {
              onSave(face.hue, seed);
            }}
            className={`grid size-10 place-items-center rounded-[6px] ${face.seed === seed ? "hue-tile shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--tile-hue)_60%,transparent)]" : "hover:bg-hover"} ${focusRing}`}
          >
            <Glyph face={{ name: face.name, seed }} cell={3} />
          </button>
        ))}
      </div>
      <div className="flex gap-[6px]">
        <Button
          variant="secondary"
          size="small"
          onClick={() => {
            setStart(firstShown(start + shownGlyphs));
          }}
          testId="look-more"
        >
          Show others
        </Button>
        <Button
          variant="ghost"
          size="small"
          onClick={() => {
            setStart(0);
            onSave(defaultHue(face.name), 0);
          }}
          testId="look-reset"
        >
          Reset
        </Button>
      </div>
      {face.image !== null && (
        <p className="text-[12px] text-dim">
          Your image shows while it&apos;s set. Remove it under Image to show the glyph.
        </p>
      )}
    </div>
  );
}

function ImagePane({
  face,
  onChoose,
  onRemove,
}: {
  face: ProjectFace;
  onChoose: () => void;
  onRemove: () => void;
}) {
  const chosen = face.image !== null;
  return (
    <div
      className={`flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-[10px] border-[1.5px] p-[14px] ${chosen ? "border-line" : "border-dashed border-ctl"}`}
    >
      {!chosen && (
        <span className="text-dim">
          <Icon name="image" size={20} />
        </span>
      )}
      <div className="flex min-w-[160px] flex-1 flex-col gap-[2px]">
        <span className="text-[13px] font-semibold">
          {chosen ? "Your image" : "Choose an image"}
        </span>
        <span className="text-[12px] text-dim">
          {chosen
            ? "Kept at 128 by 128 in the Satellite home."
            : "PNG or JPEG, square works best. Satellite keeps a 128px copy and never writes to the project."}
        </span>
      </div>
      <div className="flex gap-[6px]">
        <Button variant="secondary" size="small" onClick={onChoose} testId="look-choose-image">
          {chosen ? "Replace…" : "Choose image…"}
        </Button>
        {chosen && (
          <Button variant="ghost" size="small" onClick={onRemove} testId="look-remove-image">
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

function IconSection({ project }: { project: ProjectView }) {
  if (!useLooks().loaded) {
    return (
      <Section title="Icon">
        <div className="h-[178px] rounded-[10px] border border-line bg-raised" />
      </Section>
    );
  }
  return <IconChoice project={project} />;
}

function IconChoice({ project }: { project: ProjectView }) {
  const looks = useLooks();
  const face = looks.faceOf(project.id) ?? defaultFace(project.name);
  const [mode, setMode] = useState<IconMode>(face.image === null ? "glyph" : "image");
  return (
    <Section title="Icon">
      <div className="flex flex-col gap-4 rounded-[10px] border border-line bg-raised p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-fg2">
            Shown in the sidebar, Inbox, Agents and the main bar.
          </p>
          <Segmented label="Icon" value={mode} options={modes} onChange={setMode} />
        </div>
        <div className="flex flex-wrap items-start gap-5">
          <div data-testid="look-preview" className="flex flex-col items-start gap-3">
            <TileFace face={face} size={56} />
            <span className="flex h-7 w-[200px] items-center gap-2 rounded-[8px] bg-win px-[6px] text-[13px] font-semibold">
              <TileFace face={face} />
              <span className="min-w-0 truncate">
                <VisibleName text={project.name} />
              </span>
            </span>
          </div>
          {mode === "glyph" ? (
            <GlyphPane
              face={face}
              onSave={(hue, seed) => {
                looks.save(project.id, hue, seed);
              }}
            />
          ) : (
            <ImagePane
              face={face}
              onChoose={() => {
                void looks.chooseImage(project.id);
              }}
              onRemove={() => {
                looks.clearImage(project.id);
              }}
            />
          )}
        </div>
      </div>
    </Section>
  );
}

function Fact({ term, testId, children }: { term: string; testId: string; children: ReactNode }) {
  return (
    <div className="grid min-h-10 grid-cols-[112px_minmax(0,1fr)] items-baseline gap-3 border-t border-line px-[14px] py-[10px] text-[13px] first:border-t-0">
      <dt className="text-dim">{term}</dt>
      <dd data-testid={testId} className="break-words text-fg select-text">
        {children}
      </dd>
    </div>
  );
}

function Path({ text }: { text: string }) {
  return (
    <span
      dir="ltr"
      className="font-mono text-[12px] break-all whitespace-pre-wrap [unicode-bidi:isolate]"
    >
      <VisibleName text={text} />
    </span>
  );
}

export function ProjectSettings({
  project,
  sessions,
  onShowAgents,
  onRemove,
  onBack,
  frame,
  edges,
  start,
}: ProjectSettingsProps) {
  const branch = project.workspaces.find(({ key }) => key === "main")?.branch ?? null;
  return (
    <Page
      parent={{ name: project.name, onOpen: onShowAgents }}
      here="Project settings"
      title={visibleText(project.name)}
      lead="How this project looks in Satellite and where it lives."
      testId="project-settings"
      returnTo="about-repo"
      onBack={onBack}
      frame={frame}
      edges={edges}
      focusFirst="[data-testid='project-settings-back']"
      start={start}
    >
      <IconSection project={project} />
      <Section title="About">
        <dl className="flex-none overflow-hidden rounded-[10px] border border-line">
          <Fact term="Folder" testId="repo-folder">
            <Path text={project.folder} />
          </Fact>
          {project.missing !== null && (
            <Fact term="State" testId="repo-state">
              {states[project.missing]}
            </Fact>
          )}
          {branch !== null && (
            <Fact term="Branch" testId="repo-branch">
              <Path text={branch} />
            </Fact>
          )}
          <Fact term="Workspaces" testId="repo-workspaces">
            {workspacesWords(project)}
          </Fact>
          {project.worktrees !== undefined && (
            <Fact term="Worktrees" testId="repo-worktrees">
              <Path text={project.worktrees} /> in the Satellite home
            </Fact>
          )}
          <Fact term="Open sessions" testId="repo-sessions">
            {String(sessions)}
          </Fact>
        </dl>
      </Section>
      <section
        aria-label="Remove this project"
        className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-6"
      >
        <div className="flex min-w-[240px] flex-1 flex-col gap-1">
          <h3 className="text-[13px] font-semibold">Remove this project</h3>
          <p className="text-[13px] text-fg2">
            Satellite forgets it and leaves its folder where it is. It asks first.
          </p>
        </div>
        <Button variant="danger" onClick={onRemove} testId="remove-project">
          Remove this project
        </Button>
      </section>
    </Page>
  );
}

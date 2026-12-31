import { join } from "node:path";
import { z } from "zod";
import {
  customAgentId,
  defaultInterfaceState,
  filesLimits,
  interfaceLimits,
  interfaceState,
  railTab,
  themeChoice,
  type FileTabs,
  type InterfaceState,
} from "../../shared/bridge-contract.ts";
import { deckId } from "../../shared/deck.ts";
import { isChangePath } from "../changes/file-sides.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers } from "../bridge/registry.ts";
import type { Projects } from "../projects/project-list.ts";
import { createJsonWriter, readJsonFile, type JsonReadOutcome } from "./json-file.ts";

export interface InterfaceFile {
  load(): Promise<{ state: InterfaceState; notice: string | null }>;
  save(state: InterfaceState | (() => Promise<InterfaceState>)): Promise<void>;
  flush(): Promise<void>;
}
interface RecordedWorkspaces {
  read: boolean;
  workspaces: ReadonlySet<string>;
}
interface LoadedInterface {
  state: InterfaceState;
  notice: string | null;
  writable: boolean;
}

export const fileVersion = 14;
export const unrecordedVersion = "0.0.0";
const storedState = interfaceState.extend({
  theme: z.string().max(100).pipe(themeChoice).catch("system"),
  railTab: railTab.nullable().catch(null),
});
const version14 = storedState.extend({ version: z.literal(fileVersion) });
const thirteenState = storedState.omit({ pinned: true });
const version13 = thirteenState.extend({ version: z.literal(13) });
const twelveState = thirteenState.omit({ seenVersion: true });
const version12 = twelveState.extend({ version: z.literal(12) });
const elevenState = twelveState.extend({
  agent: z.union([z.enum(["claude", "codex"]), customAgentId]),
});
const version11 = elevenState.extend({ version: z.literal(11) });
const tenState = elevenState.omit({ railTab: true });
const version10 = tenState.extend({ version: z.literal(10) });
const version9 = tenState.omit({ updates: true }).extend({ version: z.literal(9) });
const priorState = tenState.omit({ answerCards: true, updates: true });
const version8 = priorState.extend({ version: z.literal(8) });
const version7 = priorState
  .extend({ version: z.literal(7), agent: z.enum(["claude", "codex"]) })
  .transform((file): z.output<typeof version8> => ({ ...file, version: 8 }));
const version6 = priorState
  .omit({ agent: true })
  .extend({ version: z.literal(6) })
  .transform((file): z.output<typeof version8> => ({
    ...file,
    version: 8,
    agent: "claude",
  }));
const legacyState = priorState.omit({ rail: true, agent: true }).extend({
  columns: z.strictObject({
    left: z.int().min(200).max(360),
    right: z.int().min(360).max(640),
  }),
});
const version5 = legacyState.extend({ version: z.literal(5) });
const version4 = legacyState
  .omit({ sidebar: true })
  .extend({ version: z.literal(4) })
  .transform((file): z.output<typeof version5> => ({ ...file, version: 5, sidebar: "shown" }));
const version3 = legacyState
  .omit({ sidebar: true, guideSeen: true })
  .extend({ version: z.literal(3) })
  .transform((file): z.output<typeof version5> => ({
    ...file,
    version: 5,
    sidebar: "shown",
    guideSeen: true,
  }));
const version2 = legacyState
  .omit({ sidebar: true, files: true, guideSeen: true })
  .extend({ version: z.literal(2) })
  .transform((file): z.output<typeof version5> => ({
    ...file,
    version: 5,
    sidebar: "shown",
    files: [],
    guideSeen: true,
  }));
const version1 = legacyState
  .omit({ sidebar: true, notifications: true, files: true, guideSeen: true })
  .extend({ version: z.literal(1) })
  .transform((file): z.output<typeof version5> => ({
    ...file,
    version: 5,
    sidebar: "shown",
    notifications: true,
    files: [],
    guideSeen: true,
  }));
const legacyFile = z
  .union([version1, version2, version3, version4, version5])
  .transform(({ columns, ...file }): z.output<typeof version8> => ({
    ...file,
    version: 8,
    agent: "claude",
    columns: {
      sidebar: clamp(columns.left, interfaceLimits.sidebar),
      rail: interfaceLimits.rail.initial,
    },
    rail: "shown",
  }));
const olderFile = z
  .union([version8, version7, version6, legacyFile])
  .transform((file): z.output<typeof version9> => ({
    ...file,
    version: 9,
    answerCards: true,
  }));
const olderThanTen = z
  .union([version9, olderFile])
  .transform((file): z.output<typeof version10> => ({
    ...file,
    version: 10,
    updates: true,
  }));
const olderThanEleven = z
  .union([version10, olderThanTen])
  .transform((file): z.output<typeof version11> => ({
    ...file,
    version: 11,
    railTab: null,
  }));
const olderThanTwelve = z
  .union([version11, olderThanEleven])
  .transform((file): z.output<typeof version12> => ({ ...file, version: 12 }));
const olderThanThirteen = z
  .union([version12, olderThanTwelve])
  .transform((file): z.output<typeof version13> => ({
    ...file,
    version: 13,
    seenVersion: unrecordedVersion,
  }));
const olderThanFourteen = z
  .union([version13, olderThanThirteen])
  .transform((file): z.output<typeof version14> => ({ ...file, version: fileVersion, pinned: [] }));
const fileSchema = z.union([version14, olderThanFourteen]);
const notices: Record<JsonReadOutcome["kind"], string | null> = {
  read: null,
  missing: null,
  "set-aside":
    "Satellite couldn't read its saved layout, so it set that file aside and started fresh.",
  "not-moved":
    "Satellite couldn't read its saved layout or move it aside, so it started fresh and won't save layout changes for now.",
  "not-read":
    "Satellite couldn't open its saved layout, so it started fresh, left the file as it is and won't save layout changes for now.",
  newer:
    "Your layout was saved by a newer Satellite, so this one leaves it untouched and starts with a fresh one it won't save.",
};
const saveFailure =
  "Satellite couldn't save the layout. It keeps working and saves again on the next change.";

function clamp(value: number, { min, max }: { min: number; max: number }): number {
  return Math.min(max, Math.max(min, value));
}

async function readInterfaceFile(file: string): Promise<LoadedInterface> {
  const { value, outcome } = await readJsonFile(
    file,
    fileSchema,
    { ...defaultInterfaceState, version: fileVersion },
    fileVersion,
  );
  return {
    state: {
      selected: value.selected,
      columns: value.columns,
      sidebar: value.sidebar,
      rail: value.rail,
      theme: value.theme,
      notifications: value.notifications,
      answerCards: value.answerCards,
      updates: value.updates,
      agent: value.agent,
      railTab: value.railTab,
      pinned: value.pinned,
      files: value.files,
      guideSeen: outcome.kind === "read" || outcome.kind === "missing" ? value.guideSeen : true,
      seenVersion: value.seenVersion,
    },
    notice: notices[outcome.kind],
    writable:
      outcome.kind !== "not-moved" && outcome.kind !== "not-read" && outcome.kind !== "newer",
  };
}

export function createInterfaceFile(home: string): InterfaceFile {
  const file = join(home, "interface.json");
  const writer = createJsonWriter(file);
  let cached: Promise<LoadedInterface> | undefined;
  let saving: Promise<unknown> = Promise.resolve();
  const load = () => {
    cached ??= readInterfaceFile(file).then(async (loaded) => {
      if (loaded.notice !== null && loaded.writable) {
        await writer.write({ version: fileVersion, ...loaded.state }).catch(() => undefined);
      }
      return loaded;
    });
    return cached;
  };
  return {
    async load() {
      const { state, notice } = await load();
      return { state, notice };
    },
    save(next) {
      const run = saving.then(async () => {
        const state = typeof next === "function" ? await next() : next;
        const loaded = await load();
        cached = Promise.resolve({ ...loaded, state });
        if (loaded.writable) await writer.write({ version: fileVersion, ...state });
      });
      saving = run.catch(() => undefined);
      return run;
    },
    async flush() {
      let settled: Promise<unknown> | undefined;
      while (settled !== saving) {
        settled = saving;
        await settled;
      }
      await writer.flush();
    },
  };
}

const controlCharacter = /\p{Cc}/u;

function keptPath(path: string): boolean {
  return (
    path.length <= filesLimits.tabPathChars && !controlCharacter.test(path) && isChangePath(path)
  );
}

function workspaceKey({ projectId, workspace }: FileTabs): string {
  return `${projectId}/${workspace}`;
}

export function keptTabs(
  tabs: readonly FileTabs[],
  workspaces: ReadonlySet<string> | null,
): FileTabs[] {
  return tabs.flatMap((entry) => {
    if (workspaces?.has(workspaceKey(entry)) === false) return [];
    const paths = entry.paths.filter(keptPath);
    const shown = entry.paths[entry.active];
    const at = shown === undefined ? -1 : paths.indexOf(shown);
    return paths.length === 0 ? [] : [{ ...entry, paths, active: Math.max(at, 0) }];
  });
}

export async function recordedWorkspaces({
  knownIds,
  store,
}: Pick<Projects, "knownIds"> & {
  store: Pick<Projects["store"], "list">;
}): Promise<RecordedWorkspaces> {
  const read = (await knownIds()) !== undefined;
  const projects = await store.list();
  const workspaces = new Set([
    `${deckId}/main`,
    ...projects.flatMap(({ id, workspaces: own }) => [
      `${id}/main`,
      ...own.map((workspace) => `${id}/${workspace.id}`),
    ]),
  ]);
  return { read, workspaces };
}

function withUnlisted(
  tabs: readonly FileTabs[],
  saved: readonly FileTabs[],
  listed: ReadonlySet<string>,
): FileTabs[] {
  const asked = new Set(tabs.map(workspaceKey));
  const unlisted = saved.filter((entry) => {
    const key = workspaceKey(entry);
    return !listed.has(key) && !asked.has(key);
  });
  return keptTabs([...tabs, ...unlisted], null).slice(0, filesLimits.tabbedWorkspaces);
}

function recordedOrUnknown(
  recorded: () => Promise<RecordedWorkspaces>,
): Promise<RecordedWorkspaces | null> {
  return recorded().catch(() => null);
}

export function interfaceHandlers(
  file: InterfaceFile,
  apply: (state: InterfaceState) => void,
  recorded: () => Promise<RecordedWorkspaces>,
): Pick<BridgeHandlers, "interface.load" | "interface.save"> {
  let noticeGiven = false;
  let lastTabs: { asked: string; kept: FileTabs[] } | undefined;
  const filesOf = async (tabs: FileTabs[]): Promise<FileTabs[]> => {
    const asked = JSON.stringify(tabs);
    if (lastTabs?.asked === asked) return lastTabs.kept;
    const known = await recordedOrUnknown(recorded);
    if (known?.read === false) {
      return withUnlisted(tabs, (await file.load()).state.files, known.workspaces);
    }
    const kept = keptTabs(tabs, known?.workspaces ?? null);
    if (known !== null) lastTabs = { asked, kept };
    return kept;
  };
  const kept = async (state: InterfaceState) => {
    const next = { ...state, files: await filesOf(state.files) };
    apply(next);
    return next;
  };
  const saved = async (state: InterfaceState) => {
    try {
      await file.save(() => kept(state));
    } catch (error) {
      console.error("Satellite could not write interface.json", error);
      throw new BridgeFailure("failed", saveFailure);
    }
    return {};
  };
  return {
    "interface.load": async () => {
      const { state, notice } = await file.load();
      const known = await recordedOrUnknown(recorded);
      const listed = known?.read === true ? known.workspaces : null;
      const answer = {
        state: { ...state, files: keptTabs(state.files, listed) },
        notice: noticeGiven ? null : notice,
      };
      noticeGiven = true;
      return answer;
    },
    "interface.save": ({ state }) => saved(state),
  };
}

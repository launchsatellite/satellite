import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { z } from "zod";
import type { BridgeResponse, ProjectLook } from "../../shared/bridge-contract.ts";
import {
  defaultHue,
  glyphSeedLimit,
  projectHues,
  type ProjectHue,
} from "../../shared/project-glyph.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers } from "../bridge/registry.ts";
import { shownProjectName, type ProjectStore } from "../projects/project-list.ts";
import { projectLimit, type StoredProject } from "../projects/projects-file.ts";
import { createJsonWriter, readJsonFile, type JsonReadOutcome } from "../state/json-file.ts";
import { cutIcon, deleteIcon, iconIds, readIcon, saveIcon, type IconCut } from "./project-icons.ts";

interface StoredLook {
  projectId: string;
  hue: ProjectHue;
  seed: number;
}
export interface Looks {
  handlers: Pick<
    BridgeHandlers,
    "looks.list" | "looks.save" | "looks.choose-image" | "looks.clear-image"
  >;
  forget(projectId: string): Promise<void>;
  flush(): Promise<void>;
}
interface LooksOptions {
  home: string;
  store: Pick<ProjectStore, "list" | "project" | "writable">;
  chooseImage: (window: BrowserWindow | undefined) => Promise<string | undefined>;
  window: () => BrowserWindow | undefined;
  cut: IconCut;
}

const fileVersion = 1;
const fileSchema = z
  .strictObject({
    version: z.literal(fileVersion),
    looks: z
      .array(
        z.strictObject({
          projectId: z.uuid(),
          hue: z.enum(projectHues),
          seed: z.int().min(0).max(glyphSeedLimit),
        }),
      )
      .max(projectLimit),
  })
  .refine(({ looks }) => new Set(looks.map(({ projectId }) => projectId)).size === looks.length);
const unwritable = new Set<JsonReadOutcome["kind"]>(["not-moved", "not-read", "newer"]);
const refusals: Partial<Record<JsonReadOutcome["kind"], string>> = {
  newer:
    "Your project icons were saved by a newer Satellite, so this one won't change them. Open that newer version to change an icon.",
};
const notSaved = "Satellite couldn't save the icon. Nothing changed.";

function nameOf(project: StoredProject): string {
  return shownProjectName(project.path);
}

function isDefault(project: StoredProject, hue: ProjectHue, seed: number): boolean {
  return seed === 0 && hue === defaultHue(nameOf(project));
}

export function createLooks({ home, store, chooseImage, window, cut }: LooksOptions): Looks {
  const file = join(home, "project-looks.json");
  const writer = createJsonWriter(file);
  let loading: Promise<JsonReadOutcome["kind"]> | undefined;
  let stored: readonly StoredLook[] = [];
  let changing: Promise<unknown> = Promise.resolve();
  let choosing = false;
  let swept = false;

  const load = () => {
    loading ??= readJsonFile(
      file,
      fileSchema,
      { version: fileVersion, looks: [] },
      fileVersion,
    ).then(({ value, outcome }) => {
      stored = value.looks;
      if (outcome.kind !== "read" && outcome.kind !== "missing") {
        console.error(`Satellite could not use project-looks.json, ${outcome.kind}`);
      }
      return outcome.kind;
    });
    return loading;
  };

  const lookOf = async (project: StoredProject): Promise<ProjectLook> => {
    const kept = stored.find(({ projectId }) => projectId === project.id);
    return {
      projectId: project.id,
      hue: kept?.hue ?? defaultHue(nameOf(project)),
      seed: kept?.seed ?? 0,
      image: await readIcon(home, project.id),
    };
  };

  const queued = <T>(act: () => Promise<T>): Promise<T> => {
    const run = changing.then(act);
    changing = run.catch(() => undefined);
    return run;
  };

  const knownIds = async (): Promise<Set<string> | undefined> =>
    (await store.writable()) ? new Set((await store.list()).map(({ id }) => id)) : undefined;

  const refuseUnwritable = async () => {
    const kind = await load();
    if (unwritable.has(kind)) throw new BridgeFailure("refused", refusals[kind] ?? notSaved);
  };

  const write = async (changed: readonly StoredLook[]) => {
    await refuseUnwritable();
    const known = await knownIds();
    const next =
      known === undefined ? changed : changed.filter(({ projectId }) => known.has(projectId));
    try {
      await writer.write({ version: fileVersion, looks: next });
    } catch (error) {
      console.error("Satellite could not write project-looks.json", error);
      throw new BridgeFailure("failed", notSaved);
    }
    stored = next;
  };

  const sweepIcons = async () => {
    const known = await knownIds();
    if (known === undefined) return;
    for (const projectId of await iconIds(home)) {
      if (known.has(projectId)) continue;
      await deleteIcon(home, projectId).catch((error: unknown) => {
        console.error("Satellite could not delete a forgotten project's icon", error);
      });
    }
  };

  const forget = (projectId: string) =>
    queued(async () => {
      await deleteIcon(home, projectId).catch((error: unknown) => {
        console.error("Satellite could not delete a removed project's icon", error);
      });
      const kind = await load();
      const next = stored.filter((look) => look.projectId !== projectId);
      if (next.length === stored.length || unwritable.has(kind)) return;
      try {
        await writer.write({ version: fileVersion, looks: next });
        stored = next;
      } catch (error) {
        console.error("Satellite could not forget a removed project's look", error);
      }
    });

  return {
    forget,
    async flush() {
      let settled: Promise<unknown> | undefined;
      while (settled !== changing) {
        settled = changing;
        await settled;
      }
      await writer.flush();
    },
    handlers: {
      "looks.list": async () => {
        if (!unwritable.has(await load()) && !swept) {
          swept = true;
          await queued(sweepIcons).catch((error: unknown) => {
            console.error("Satellite could not sweep the project icons", error);
          });
        }
        const looks = await Promise.all((await store.list()).map(lookOf));
        return { looks };
      },
      "looks.save": ({ projectId, hue, seed }) =>
        queued(async () => {
          await load();
          const project = await store.project(projectId);
          const others = stored.filter((look) => look.projectId !== projectId);
          await write(
            isDefault(project, hue, seed) ? others : [...others, { projectId, hue, seed }],
          );
          return { look: await lookOf(project) };
        }),
      "looks.choose-image": async ({ projectId }) => {
        await store.project(projectId);
        await refuseUnwritable();
        if (choosing) throw new BridgeFailure("refused", "The file dialog is already open.");
        choosing = true;
        let path: string | undefined;
        try {
          path = await chooseImage(window());
        } finally {
          choosing = false;
        }
        if (path === undefined) return { outcome: "canceled" };
        const icon = await cutIcon(path, cut);
        if (icon.kind === "refused") throw new BridgeFailure("refused", icon.sentence);
        return queued(async (): Promise<BridgeResponse<"looks.choose-image">> => {
          await refuseUnwritable();
          const project = await store.project(projectId);
          try {
            await saveIcon(home, projectId, icon.png);
          } catch (error) {
            console.error("Satellite could not write a project icon", error);
            throw new BridgeFailure("failed", notSaved);
          }
          return { outcome: "chosen", look: await lookOf(project) };
        });
      },
      "looks.clear-image": ({ projectId }) =>
        queued(async () => {
          await refuseUnwritable();
          const project = await store.project(projectId);
          try {
            await deleteIcon(home, projectId);
          } catch (error) {
            console.error("Satellite could not delete a project icon", error);
            throw new BridgeFailure("failed", "Satellite couldn't remove the image. Try again.");
          }
          return { look: await lookOf(project) };
        }),
    },
  };
}

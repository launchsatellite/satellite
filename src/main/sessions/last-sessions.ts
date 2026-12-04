import { join } from "node:path";
import { z } from "zod";
import { workspaceKey, type WorkspaceRef } from "../../shared/bridge-contract.ts";
import { isGone, steadyMs, type Hold } from "../platform/session-process.ts";
import { processId, time } from "../platform/terminal-messages.ts";
import { createJsonWriter, readJsonFile } from "../state/json-file.ts";

export interface LastSessions {
  get(ref: WorkspaceRef): Promise<string | undefined>;
  set(ref: WorkspaceRef, sessionId: string): Promise<void>;
  forget(ref: WorkspaceRef, sessionId: string): Promise<void>;
  keepOnly(recorded: readonly WorkspaceRef[]): Promise<void>;
  forgetProject(projectId: string): Promise<void>;
  hold(hold: Hold): Promise<boolean>;
  held(sessionId?: string): Promise<readonly Hold[]>;
  release(launch: string): Promise<void>;
  flush(): Promise<void>;
}
type Entry = z.output<typeof entrySchema>;
interface Kept {
  last: Entry[];
  holds: Hold[];
}
interface Loaded extends Kept {
  writable: boolean;
}

const entryLimit = 4200;
const holdLimit = 200;
const folderChars = 32_768;
const entrySchema = z.strictObject({
  projectId: z.uuid(),
  workspace: workspaceKey,
  sessionId: z.uuid(),
});
const holdSchema = z.strictObject({
  launch: z.uuid(),
  sessionId: z.uuid(),
  folder: z.string().min(1).max(folderChars),
  pid: processId,
  host: processId,
  before: time.nullable(),
  after: time.nullable(),
  lost: time,
  timer: time,
});
const last = z
  .array(entrySchema)
  .max(entryLimit)
  .refine((entries) => new Set(entries.map(pairOf)).size === entries.length);
const holds = z
  .array(holdSchema)
  .max(holdLimit)
  .refine((kept) => new Set(kept.map(({ launch }) => launch)).size === kept.length);
const fileSchema = z.discriminatedUnion("version", [
  z.strictObject({ version: z.literal(1), last }),
  z.strictObject({ version: z.literal(2), last, holds }),
]);

function pairOf(ref: WorkspaceRef): string {
  return `${ref.projectId}/${ref.workspace}`;
}

async function readLastSessions(file: string): Promise<Loaded> {
  const { value, outcome } = await readJsonFile<z.output<typeof fileSchema>>(
    file,
    fileSchema,
    { version: 2, last: [], holds: [] },
    2,
  );
  if (outcome.kind !== "read" && outcome.kind !== "missing") {
    console.error(
      `sessions.json could not be read (${outcome.kind}), so no session is offered to resume`,
    );
  }
  return {
    last: value.last,
    holds: value.version === 1 ? [] : value.holds,
    writable:
      outcome.kind !== "not-moved" && outcome.kind !== "not-read" && outcome.kind !== "newer",
  };
}

export function createLastSessions(home: string): LastSessions {
  const file = join(home, "sessions.json");
  const writer = createJsonWriter(file);
  let cached: Promise<Loaded> | undefined;
  const load = () => {
    cached ??= readLastSessions(file);
    return cached;
  };
  let changes: Promise<unknown> = Promise.resolve();
  const apply = async (
    change: (kept: Kept) => Partial<Kept> | undefined,
    durable: boolean,
  ): Promise<boolean> => {
    const loaded = await load();
    if (durable && !loaded.writable) return false;
    const changed = change(loaded);
    if (changed === undefined) return true;
    const next = { ...loaded, ...changed };
    if (!next.writable) {
      cached = Promise.resolve(next);
      return false;
    }
    try {
      await writer.write({ version: 2, last: next.last, holds: next.holds });
      cached = Promise.resolve(next);
      return true;
    } catch (error) {
      console.error("sessions.json could not be saved", error);
      return false;
    }
  };
  const save = (
    change: (kept: Kept) => Partial<Kept> | undefined,
    durable = false,
  ): Promise<boolean> => {
    const saved = changes
      .then(() => apply(change, durable))
      .catch((error: unknown) => {
        console.error("sessions.json could not be changed", error);
        return false;
      });
    changes = saved;
    return saved;
  };
  const opened = steadyMs();
  void save(({ holds: kept }) => {
    const left = kept.filter(({ pid, timer }) => timer <= opened && !isGone(pid));
    return left.length === kept.length ? undefined : { holds: left };
  });
  return {
    async get(ref) {
      const pair = pairOf(ref);
      return (await load()).last.find((entry) => pairOf(entry) === pair)?.sessionId;
    },
    async set(ref, sessionId) {
      const parsed = entrySchema.safeParse({ ...ref, sessionId });
      if (!parsed.success) return;
      const entry = parsed.data;
      await save(({ last }) => {
        const pair = pairOf(entry);
        if (last.some((kept) => pairOf(kept) === pair && kept.sessionId === sessionId)) {
          return undefined;
        }
        return {
          last: [...last.filter((kept) => pairOf(kept) !== pair), entry].slice(-entryLimit),
        };
      });
    },
    async forget(ref, sessionId) {
      const pair = pairOf(ref);
      await save(({ last }) => {
        const kept = last.filter(
          (entry) => pairOf(entry) !== pair || entry.sessionId !== sessionId,
        );
        return kept.length === last.length ? undefined : { last: kept };
      }, true);
    },
    async keepOnly(recorded) {
      const pairs = new Set(recorded.map(pairOf));
      await save(({ last }) => {
        const kept = last.filter((entry) => pairs.has(pairOf(entry)));
        return kept.length === last.length ? undefined : { last: kept };
      });
    },
    async forgetProject(projectId) {
      const saved = await save(({ last }) => {
        const kept = last.filter((entry) => entry.projectId !== projectId);
        return kept.length === last.length ? undefined : { last: kept };
      }, true);
      if (!saved) throw new Error("sessions.json could not forget a project's sessions");
    },
    async hold(hold) {
      const parsed = holdSchema.safeParse(hold);
      let fits = parsed.success;
      const saved =
        parsed.success &&
        (await save(({ holds }) => {
          if (holds.some(({ launch }) => launch === hold.launch)) return { holds };
          const kept = holds.length < holdLimit ? holds : holds.filter(({ pid }) => !isGone(pid));
          fits = kept.length < holdLimit;
          return fits ? { holds: [...kept, parsed.data] } : undefined;
        }));
      if (!saved || !fits) console.error("A conversation's hold could not be saved");
      return saved && fits;
    },
    async held(sessionId) {
      await changes;
      const { holds } = await load();
      return holds.filter((hold) => sessionId === undefined || hold.sessionId === sessionId);
    },
    async release(launch) {
      await save(({ holds }) => {
        const kept = holds.filter((hold) => hold.launch !== launch);
        return kept.length === holds.length ? undefined : { holds: kept };
      });
    },
    async flush() {
      await changes;
      await writer.flush();
    },
  };
}

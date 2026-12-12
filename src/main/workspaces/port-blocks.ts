import { join } from "node:path";
import { z } from "zod";
import { workspaceKey, type WorkspaceRef } from "../../shared/bridge-contract.ts";
import { createJsonWriter, readJsonFile } from "../state/json-file.ts";

export interface PortBlocks {
  blockOf(ref: WorkspaceRef): Promise<number | undefined>;
  keepOnly(recorded: readonly WorkspaceRef[]): Promise<void>;
}
type Block = z.output<typeof blockSchema>;
interface Loaded {
  blocks: Block[];
  writable: boolean;
}

export const portBlocks = { first: 20_000, size: 10, count: 400 };

const lastBlock = portBlocks.first + (portBlocks.count - 1) * portBlocks.size;
const blockSchema = z.strictObject({
  projectId: z.uuid(),
  workspace: workspaceKey,
  port: z.int().min(portBlocks.first).max(lastBlock).multipleOf(portBlocks.size),
});
const fileSchema = z.strictObject({
  version: z.literal(1),
  blocks: z
    .array(blockSchema)
    .max(portBlocks.count)
    .refine(
      (blocks) =>
        new Set(blocks.map(pairOf)).size === blocks.length &&
        new Set(blocks.map(({ port }) => port)).size === blocks.length,
    ),
});

function pairOf(ref: WorkspaceRef): string {
  return `${ref.projectId}/${ref.workspace}`;
}

async function readPortBlocks(file: string): Promise<Loaded> {
  const { value, outcome } = await readJsonFile<z.output<typeof fileSchema>>(
    file,
    fileSchema,
    { version: 1, blocks: [] },
    1,
  );
  if (outcome.kind !== "read" && outcome.kind !== "missing") {
    console.error(
      `ports.json could not be read (${outcome.kind}), so workspaces take new port blocks`,
    );
  }
  return {
    blocks: value.blocks,
    writable:
      outcome.kind !== "not-moved" && outcome.kind !== "not-read" && outcome.kind !== "newer",
  };
}

export function freeBlock(taken: ReadonlySet<number>): number | undefined {
  for (let port = portBlocks.first; port <= lastBlock; port += portBlocks.size) {
    if (!taken.has(port)) return port;
  }
  return undefined;
}

export function createPortBlocks(home: string): PortBlocks {
  const file = join(home, "ports.json");
  const writer = createJsonWriter(file);
  let cached: Promise<Loaded> | undefined;
  const load = () => {
    cached ??= readPortBlocks(file);
    return cached;
  };
  let changes: Promise<unknown> = Promise.resolve();
  const apply = async (change: (blocks: readonly Block[]) => Block[] | undefined) => {
    const loaded = await load();
    const blocks = change(loaded.blocks);
    if (blocks === undefined) return;
    cached = Promise.resolve({ ...loaded, blocks });
    if (loaded.writable) await writer.write({ version: 1, blocks });
  };
  const save = (change: (blocks: readonly Block[]) => Block[] | undefined): Promise<void> => {
    const saved = changes
      .then(() => apply(change))
      .catch((error: unknown) => {
        console.error("ports.json could not be saved", error);
      });
    changes = saved;
    return saved;
  };
  return {
    async blockOf(ref) {
      const pair = pairOf(ref);
      let port: number | undefined;
      await save((blocks) => {
        port = blocks.find((block) => pairOf(block) === pair)?.port;
        if (port !== undefined) return undefined;
        port = freeBlock(new Set(blocks.map((block) => block.port)));
        return port === undefined ? undefined : [...blocks, { ...ref, port }];
      });
      return port;
    },
    async keepOnly(recorded) {
      const pairs = new Set(recorded.map(pairOf));
      await save((blocks) => {
        const kept = blocks.filter((block) => pairs.has(pairOf(block)));
        return kept.length === blocks.length ? undefined : kept;
      });
    },
  };
}

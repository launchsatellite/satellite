import { text } from "node:stream/consumers";
import type { z } from "zod";
import { kitCalls, type KitCall, type KitVerb } from "../kit-calls.ts";
import { ask } from "./kit-ask.ts";
import { makeFolders, writeJson } from "./kit-folders.ts";
import { make, prepare, repeatSetup, useAccount } from "./kit-make.ts";
import { foldersOf, readRecord, storedProject, variablesFile } from "./kit-project.ts";
import { report } from "./kit-report.ts";
import { closeSession, hearHook, hearKey, listen, openSession } from "./kit-sessions.ts";

const schemas: { [V in KitVerb]: z.ZodType<KitCall<V>> } = kitCalls;
const verbs: { [V in KitVerb]: (call: KitCall<V>) => Promise<unknown> } = {
  prepare,
  setup: ({ setup }) => repeatSetup(setup),
  variables: ({ variables }) => writeJson(variablesFile, variables),
  account: useAccount,
  make,
  report,
  ask,
  open: async (call) => {
    const record = await readRecord();
    if (record === undefined) throw new Error("This copy isn't prepared yet.");
    const folders = record.step === "ready" ? foldersOf(await storedProject(record)) : [];
    process.exitCode = await openSession(call, folders);
    return undefined;
  },
  close: ({ id }) => closeSession(id),
  key: hearKey,
  hook: async ({ id, name }) => hearHook(id, name, await text(process.stdin)),
  listen: ({ id }) => listen(id),
};

function runVerb<V extends KitVerb>(
  verb: V,
  schema: z.ZodType<KitCall<V>>,
  call: unknown,
): Promise<unknown> {
  return verbs[verb](schema.parse(call));
}

function isVerb(name: string): name is KitVerb {
  return Object.hasOwn(verbs, name);
}

async function main(): Promise<void> {
  const [verb = "", call = "{}"] = process.argv.slice(2);
  if (!isVerb(verb)) throw new Error("Satellite's script doesn't know that request.");
  await makeFolders();
  const result = await runVerb(verb, schemas[verb], JSON.parse(call));
  if (result !== undefined) process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().then(
  () => {
    process.stdout.write("", () => {
      process.exit();
    });
  },
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : "Failed"}\n`, () => {
      process.exit(1);
    });
  },
);

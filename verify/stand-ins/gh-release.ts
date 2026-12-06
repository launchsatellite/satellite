import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { ZipFile } from "yazl";

interface Printed {
  stdout: string;
  stderr: string;
  exitCode: number;
}

const releaseFolder = join(import.meta.dirname, "..", "extensions", "notepad");

function valueAfter(args: readonly string[], flag: string): string {
  return args[args.indexOf(flag) + 1] ?? "";
}

async function zipped(version: string): Promise<Buffer> {
  const zip = new ZipFile();
  for (const name of await readdir(releaseFolder)) {
    const text = await readFile(join(releaseFolder, name), "utf8");
    const shipped = name === "satellite-extension.json" ? text.replace("1.0.0", version) : text;
    zip.addBuffer(Buffer.from(shipped), name);
  }
  zip.end();
  return buffer(zip.outputStream);
}

export async function releaseAnswer(args: readonly string[]): Promise<Printed | undefined> {
  const [command, action, tag = ""] = args;
  if (command === "release" && action === "download") {
    const folder = valueAfter(args, "-D");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "extension.zip"), await zipped(tag.replace(/^v/, "")));
    return { stdout: "", stderr: "", exitCode: 0 };
  }
  if (command === "attestation" && action === "verify") {
    return valueAfter(args, "-R").endsWith("-unattested")
      ? { stdout: "", stderr: "no attestations found\n", exitCode: 1 }
      : { stdout: "", stderr: "", exitCode: 0 };
  }
  return undefined;
}

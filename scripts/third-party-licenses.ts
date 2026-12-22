import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "vite";
import { z } from "zod";
import { curatedThemes } from "../src/shared/themes/curated-themes.ts";
import {
  checkEntryGrammars,
  checkSameGrammar,
  grammarName,
  grammarNotice,
  grammarNotices,
  unlicensedGrammarStub,
} from "./grammar-notices.ts";

const manifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  license: z.string().optional(),
  author: z.string().optional().catch(undefined),
  devDependencies: z.record(z.string(), z.string()).optional(),
});
const lockSchema = z.object({
  packages: z.record(
    z.string(),
    z.object({ dev: z.boolean().optional(), os: z.array(z.string()).optional() }),
  ),
});

export const thirdPartyLicensesFile = "third-party-licenses.md";

async function manifest(folder: string): Promise<z.infer<typeof manifestSchema>> {
  return manifestSchema.parse(JSON.parse(await readFile(join(folder, "package.json"), "utf8")));
}

async function runtimePackages(): Promise<string[]> {
  const { packages } = lockSchema.parse(JSON.parse(await readFile("package-lock.json", "utf8")));
  return Object.entries(packages)
    .filter(([folder, { dev, os }]) => folder !== "" && dev !== true && os === undefined)
    .map(([folder]) => folder)
    .filter((folder) => folder !== "node_modules/node-addon-api");
}

const packageFolder = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/@]+)[\\/]/;
const licenceFile = /^licen[cs]e(?:\.md|\.txt)?$/i;

function mitNotice(author: string): string {
  return `MIT License

Copyright (c) ${author}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
}

async function licenceText(folder: string): Promise<string> {
  const file = (await readdir(folder)).find((entry) => licenceFile.test(entry));
  if (file !== undefined) return readFile(join(folder, file), "utf8");
  const { name, license, author } = await manifest(folder);
  if (license === "MIT" && author !== undefined) return mitNotice(author);
  throw new Error(`${name} ships without a licence file`);
}

async function packageSections(folders: string[], listed: string): Promise<string[]> {
  const sections = new Map<string, string>();
  for (const folder of folders) {
    const { name, version, license } = await manifest(folder);
    const heading = `## ${name} - ${version} `;
    if (listed.includes(heading) || sections.has(heading)) continue;
    const text = (await licenceText(folder)).trim();
    sections.set(heading, `${heading}(${license ?? "see below"})\n\n${text}\n`);
  }
  return [...sections.values()];
}

async function monacoNotices(): Promise<string> {
  const folder = join("node_modules", "monaco-editor");
  const { name, version } = await manifest(folder);
  const text = await readFile(join(folder, "ThirdPartyNotices.txt"), "utf8");
  return `## ${name} - ${version} third-party notices\n\n${text.trim()}\n`;
}

async function grammarSection(grammars: Set<string>): Promise<string[]> {
  if (grammars.size === 0) return [];
  const { version } = await manifest(join("node_modules", "tm-grammars"));
  const heading = `## The code viewer's grammars, from tm-grammars - ${version}`;
  return [
    `${heading}\n\nGrammars ${[...grammars].sort().join(", ")}.\n\n${grammarNotices(grammars)}\n`,
  ];
}

async function shippedOutsideTheBundle(
  listed: string,
  grammars: Set<string>,
  workerPackages: Set<string>,
): Promise<string[]> {
  const { devDependencies = {} } = await manifest(".");
  const fonts = Object.keys(devDependencies).filter((name) =>
    /^@fontsource(-variable)?\//.test(name),
  );
  const folders = [
    ...(await runtimePackages()),
    ...[...fonts, "material-icon-theme"].map((name) => join("node_modules", name)),
    ...[...workerPackages].sort(),
  ];
  return [
    ...(await packageSections(folders, listed)),
    await monacoNotices(),
    ...curatedThemes.map(
      ({ name, site, licence }) => `## The ${name} theme, ${site}\n\n${licence}\n`,
    ),
    ...(await grammarSection(grammars)),
  ];
}

export function thirdPartyLicenses(): { page: Plugin; worker: Plugin } {
  const grammars = new Set<string>();
  const workerPackages = new Set<string>();
  const collect = (bundle: Record<string, { type: string; moduleIds?: string[] }>) => {
    for (const output of Object.values(bundle)) {
      for (const id of output.moduleIds ?? []) {
        const name = grammarName(id);
        if (name !== undefined && grammarNotice(name) !== undefined) grammars.add(name);
      }
    }
  };
  const stub = (id: string) => unlicensedGrammarStub(id);
  return {
    page: {
      name: "satellite-third-party-licenses",
      apply: "build",
      buildStart() {
        checkEntryGrammars();
      },
      load: stub,
      generateBundle(_options, bundle) {
        collect(bundle);
        for (const name of grammars) checkSameGrammar(name);
      },
      async writeBundle({ dir }) {
        if (dir === undefined) return;
        const path = join(dir, thirdPartyLicensesFile);
        const listed = await readFile(path, "utf8");
        const extra = await shippedOutsideTheBundle(listed, grammars, workerPackages);
        await writeFile(path, [listed.trimEnd(), ...extra].join("\n\n"));
      },
    },
    worker: {
      name: "satellite-third-party-licenses-worker",
      apply: "build",
      load: stub,
      generateBundle(_options, bundle) {
        collect(bundle);
        for (const output of Object.values(bundle)) {
          if (output.type !== "chunk") continue;
          for (const id of output.moduleIds) {
            const folder = packageFolder.exec(id)?.[1];
            if (folder !== undefined) workerPackages.add(folder);
          }
        }
      },
    },
  };
}

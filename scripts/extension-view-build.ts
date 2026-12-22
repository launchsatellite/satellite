import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { build, type Plugin } from "vite";

export const extensionViewFolder = join("out", "extension-view");

const fonts = [
  "@fontsource-variable/funnel-sans/files/funnel-sans-latin-wght-normal.woff2",
  "@fontsource-variable/funnel-sans/files/funnel-sans-latin-ext-wght-normal.woff2",
  "@fontsource-variable/funnel-display/files/funnel-display-latin-wght-normal.woff2",
  "@fontsource-variable/funnel-display/files/funnel-display-latin-ext-wght-normal.woff2",
  "@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2",
  "@fontsource-variable/geist-mono/files/geist-mono-latin-ext-wght-normal.woff2",
  "@fontsource/geist-pixel/files/geist-pixel-latin-400-normal.woff2",
  "@fontsource/geist-pixel/files/geist-pixel-latin-ext-400-normal.woff2",
];

async function buildExtensionView(): Promise<void> {
  await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    build: {
      outDir: extensionViewFolder,
      emptyOutDir: true,
      minify: true,
      copyPublicDir: false,
      rolldownOptions: {
        input: "src/extension-view/view.ts",
        output: { format: "iife", entryFileNames: "view.js" },
      },
    },
  });
  await copyFile("src/extension-view/theme.css", join(extensionViewFolder, "theme.css"));
  await mkdir(join(extensionViewFolder, "fonts"), { recursive: true });
  for (const font of fonts) {
    const name = font.slice(font.lastIndexOf("/") + 1);
    await copyFile(join("node_modules", font), join(extensionViewFolder, "fonts", name));
  }
}

export function extensionView(): Plugin {
  return {
    name: "satellite-extension-view",
    async closeBundle() {
      await buildExtensionView();
    },
  };
}

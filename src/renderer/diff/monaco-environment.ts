import { editor } from "monaco-editor/editor/editor.api";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { monacoScrollbarColours } from "../ui/scrollbar-look.ts";
import { isDark } from "../ui/shown-theme.ts";
import { tokenHexReader } from "../ui/token-hex.ts";
import { showThemeSyntax } from "./theme-syntax.ts";

const lowAlpha = "33";

export function applyMonacoTheme(): void {
  self.MonacoEnvironment ??= { getWorker: () => new EditorWorker() };
  if (showThemeSyntax()) return;
  const token = tokenHexReader();
  const rule = (name: string) => token(name).slice(1);
  const dark = isDark();
  editor.defineTheme("satellite", {
    base: dark ? "vs-dark" : "vs",
    inherit: false,
    rules: [
      { token: "", foreground: rule("fg") },
      { token: "comment", foreground: rule("dim"), fontStyle: "italic" },
      { token: "keyword", foreground: rule("fg"), fontStyle: "bold" },
      { token: "type", foreground: rule("fg") },
      { token: "string", foreground: rule("fg2") },
      { token: "number", foreground: rule("fg2") },
      { token: "regexp", foreground: rule("fg2") },
    ],
    colors: {
      "editor.background": token("bg"),
      "editor.foreground": token("fg"),
      "editorLineNumber.foreground": token("dim"),
      "editorLineNumber.activeForeground": token("dim"),
      "editorGutter.background": token("bg"),
      ...monacoScrollbarColours(token("fg")),
      "diffEditor.insertedLineBackground": token("add"),
      "diffEditor.removedLineBackground": token("del"),
      "diffEditor.insertedTextBackground": token("addfg") + lowAlpha,
      "diffEditor.removedTextBackground": token("delfg") + lowAlpha,
      "diffEditor.diagonalFill": token("line"),
      "editor.selectionBackground": token("sel"),
      "editor.inactiveSelectionBackground": token("sel"),
      focusBorder: token("accent"),
    },
  });
  editor.setTheme("satellite");
}

import { describe, expect, it } from "vitest";
import { visibleText } from "../../shared/visible-text.ts";
import { titleName } from "../../shared/title-name.ts";
import { sessionNames } from "./session-names.ts";

const alpha = { projectId: "repo", workspace: "alpha" };
const beta = { projectId: "repo", workspace: "beta" };

describe("titleName", () => {
  it.each([
    ["✳ Login button bug", "Login button bug"],
    ["◐ Login button bug", "Login button bug"],
    ["⠂ Login button bug", "Login button bug"],
    ["Login button bug", "Login button bug"],
    ["✳ 🚀 Launch", "🚀 Launch"],
  ])("drops one status symbol from %s, so a spinner never renames a session", (raw, name) => {
    expect(titleName(raw)).toBe(name);
  });

  it("clears the name for Claude Code's own title and keeps it for an empty one", () => {
    expect(titleName("✳ Claude Code")).toBeNull();
    expect(titleName("")).toBeUndefined();
    expect(titleName(" \u{200b} ")).toBeUndefined();
    expect(titleName("✳ ")).toBeUndefined();
    expect(titleName("⠂")).toBeUndefined();
  });

  it.each([
    "C:\\Users\\<name>\\.local\\bin\\claude.exe",
    '"C:\\Program Files\\nodejs\\node.exe" claude.ts',
    "Administrator: C:\\WINDOWS\\system32\\cmd.exe",
    "\\\\server\\share\\claude.exe",
  ])("never takes the program path the Windows console reports, %s", (raw) => {
    expect(titleName(raw)).toBeUndefined();
  });

  it("removes hidden characters and line breaks, and cuts a long title between letters", () => {
    expect(titleName("✳ Fix\u{202e} the\n\u{1b}login\u{200b}")).toBe("Fix the login");
    expect(titleName("🚀".repeat(5000))).toBe(`${"🚀".repeat(39)}…`);
  });

  it("bounds the text as it is drawn, so revealed characters can't fill a dialog", () => {
    expect(visibleText(titleName("\u{3164}".repeat(5000)) ?? "").length).toBeLessThanOrEqual(80);
    expect(visibleText(titleName(`Fix a${"\u{34f}".repeat(5000)}`) ?? "")).toBe("Fix …");
    expect(titleName(`a${"\u{301}".repeat(5000)}`)).toBeUndefined();
  });
});

describe("sessionNames", () => {
  const session = (
    key: string,
    opened: number,
    title: string | null = null,
    workspace = alpha,
  ) => ({ key, program: "claude" as const, agentName: "Claude Code", opened, title, workspace });
  const named = (sessions: Parameters<typeof sessionNames>[0]) =>
    Object.fromEntries(sessionNames(sessions));

  it("numbers equal names by the order they were opened, wherever their tabs are", () => {
    const names = { a: "Claude Code", b: "Claude Code 2", c: "Login", d: "Claude Code" };
    const [a, b, c, d] = [
      session("a", 1),
      session("b", 2),
      session("c", 3, "Login"),
      session("d", 4, null, beta),
    ] as const;
    expect(named([a, b, c, d])).toEqual(names);
    expect(named([d, c, b, a])).toEqual(names);
  });

  it("always calls a terminal Terminal, outside the numbering", () => {
    const terminal = { ...session("a", 1, "Login"), program: "shell" as const };
    expect(named([terminal, session("b", 2, "Login")])).toEqual({ a: "Terminal", b: "Login" });
  });

  it("never gives two sessions one name when a title already ends in a number", () => {
    expect(
      named([session("a", 1, "Login"), session("b", 2, "Login"), session("c", 3, "Login 2")]),
    ).toEqual({ a: "Login", b: "Login 3", c: "Login 2" });
  });
});

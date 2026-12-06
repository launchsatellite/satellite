import { describe, expect, it } from "vitest";
import { helperQuestion } from "./helper-question.ts";

const flip = String.fromCodePoint(0x202e);

describe("helperQuestion", () => {
  it("quotes every word, writes hidden characters as codes and answers Cancel to Enter", () => {
    const question = helperQuestion({
      name: "Issues",
      version: "1.0.0",
      source: "acme/issues at v1.0.0",
      views: ["Issues"],
      command: ["node", "helper.js", `--x${flip}exe.js`, 'say "hi"\nrm'],
      folder: "~/Extensions/issues",
    });
    expect(question.message).toBe("Turn on Issues?");
    expect(question.detail).toContain('"node"\n"helper.js"  "--x');
    expect(question.detail).not.toContain(flip);
    expect(question.detail).not.toContain('hi"\nrm');
    expect(question.buttons).toEqual(["Turn on", "Cancel"]);
    expect(question.defaultId).toBe(1);
    expect(question.cancelId).toBe(1);
  });
});

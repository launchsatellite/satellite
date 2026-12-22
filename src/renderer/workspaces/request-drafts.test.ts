import { expect, it } from "vitest";
import { defaultStart, moveDraft, type RequestDraft } from "./request-drafts.ts";

const blank: RequestDraft = { request: "", name: null, start: defaultStart, agent: null };
const typed: RequestDraft = {
  request: "Fix the login",
  name: "fix-login",
  start: "refs/heads/release",
  agent: "codex",
};

it("moves a request to the chosen project without leaving it in the first one", () => {
  const there = { ...blank, start: "refs/heads/next" };
  expect(moveDraft(typed, there)).toEqual({
    left: { ...blank, start: typed.start },
    moved: { ...typed, start: there.start },
  });
});

it("keeps both requests when the chosen project already has one", () => {
  const waiting = { ...blank, request: "Write the docs" };
  expect(moveDraft(typed, waiting)).toEqual({ left: typed, moved: waiting });
});

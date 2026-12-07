import { describe, expect, it } from "vitest";
import { createReportReader } from "./status-reports.ts";

const report = (body: string, end = "\u001b\\") => `\u001b]7501;${body}${end}`;
const read = (...chunks: string[]) => {
  const reader = createReportReader();
  return chunks.map((chunk) => reader(chunk).status).findLast((status) => status !== undefined);
};
const asks = (...chunks: string[]) => {
  const reader = createReportReader();
  return chunks.map((chunk) => reader(chunk).asked);
};

describe("createReportReader", () => {
  it.each([
    ["state=idle:app=codex", "idle"],
    ["state=working:app=codex", "working"],
    ["state=blocked:app=codex:kind=permission", "needs-you"],
    ["state=done:app=codex", "done"],
    ["state=error:app=codex", "idle"],
    ["state=clear", "unseen"],
    ["state=idle:broken:state=working", "working"],
    ["state=working : state = done ", "done"],
  ])("reads %s as %s", (body, status) => {
    expect(read(report(body))).toBe(status);
    expect(read(`text${report(body, "\u0007")}more`)).toBe(status);
  });

  it("reads a report cut at any character", () => {
    const whole = report("state=blocked:app=codex");
    for (let at = 0; at <= whole.length; at += 1) {
      expect(read(`a${whole.slice(0, at)}`, `${whole.slice(at)}b`)).toBe("needs-you");
    }
    expect(read(...whole.split(/(?=[^])/u))).toBe("needs-you");
  });

  it("keeps the newest report of a chunk", () => {
    expect(read(report("state=working") + report("state=nonsense") + report("state=done"))).toBe(
      "done",
    );
  });

  it.each([
    ["an unknown state", report("state=approve")],
    ["no state", report("app=codex")],
    ["a support question", report("?")],
    ["another record", report("state=done:id=child")],
    ["a spaced record id", report("state=done: id = child")],
    ["a malformed record id", report("state=done:id=a b")],
    ["a name from an object's prototype", report("state=constructor")],
    ["a control character inside", report("state=\ndone")],
    ["no end", "\u001b]7501;state=done"],
    ["another sequence", "\u001b]0;7501;state=done\u0007"],
    ["too many characters", report(`state=done:msg=${"a".repeat(4096)}`)],
  ])("ignores a report with %s", (_, data) => {
    expect(read(data)).toBeUndefined();
    expect(read(...data.split(/(?=[^])/u))).toBeUndefined();
    expect(read(data, report("state=working"))).toBe("working");
  });

  it("hears the support question, whole or cut, beside a report", () => {
    expect(asks(report("?"))).toEqual([true]);
    expect(asks(report(" ? ", "\u0007"))).toEqual([true]);
    expect(asks("\u001b]75", "01;?\u001b", "\\")).toEqual([false, false, true]);
    expect(asks(report("?") + report("state=working"), "")).toEqual([true, false]);
    expect(read(report("?") + report("state=working"))).toBe("working");
  });

  it.each([
    ["an answer with lists", report("?:states=idle")],
    ["a report", report("state=done")],
    ["no end", "\u001b]7501;?"],
    ["another sequence", "\u001b]0;7501;?\u0007"],
  ])("hears no support question in %s", (_, data) => {
    expect(asks(data)).toEqual([false]);
  });

  it("finds the next report right after a broken one", () => {
    expect(read(`\u001b]7501;state=done${report("state=working")}`)).toBe("working");
    expect(read(`\u001b]7501;${"a".repeat(5000)}\u001b`, "]7501;state=working\u0007")).toBe(
      "working",
    );
  });
});

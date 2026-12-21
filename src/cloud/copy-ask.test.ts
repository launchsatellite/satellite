import { expect, it } from "vitest";
import { processesOf } from "./copy-ask.ts";

it("lists a copy's processes under the copy that was asked, with no address to open", () => {
  const copy = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
  const workspace = { projectId: "5a7e1117-de0c-4000-8000-000000000000", workspace: "main" };
  const row = {
    ...{ workspace, session: copy, pid: 100, started: 1, command: "npm run dev", cut: false },
    ports: [{ port: 5173, url: "http://127.0.0.1:5173/" }],
  };
  const shown = processesOf(copy, { at: 1, rows: [row], more: [{ workspace, count: 2 }] });
  const here = { projectId: copy, workspace: "main" };
  expect(shown.rows).toMatchObject([{ workspace: here, ports: [{ port: 5173, url: null }] }]);
  expect(shown.more).toEqual([{ workspace: here, count: 2 }]);
});

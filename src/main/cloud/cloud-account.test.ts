import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { bridgeEvents, type CloudView } from "../../shared/bridge-contract.ts";
import { ToolStopped, type RunOptions, type ToolRun } from "../platform/tools.ts";
import { createCloudAccount } from "./cloud-account.ts";
import { createCloudSettings } from "./cloud-settings.ts";
import { createVercel } from "./vercel-command.ts";

interface Member {
  uid: string;
  username: string;
}

const me = { uid: "u1", username: "octocat" };
const mine = { id: "team_mine", slug: "octocat", name: "octocat", billing: { plan: "hobby" } };
const acme = { id: "team_acme", slug: "acme", name: "Acme", billing: { plan: "pro" } };
const visit = "\n  Visit https://vercel.com/oauth/device?user_code=WXQK-7MPD\n";

function untilAborted(options: RunOptions | undefined): Promise<ToolRun> {
  return new Promise((_resolve, reject) => {
    const stop = () => {
      reject(new ToolStopped("vercel was stopped", "stopped"));
    };
    if (options?.signal?.aborted === true) stop();
    options?.signal?.addEventListener("abort", stop);
  });
}

async function account({ signedIn = true, at = "" } = {}) {
  const home = at === "" ? await mkdtemp(join(tmpdir(), "satellite-cloud-")) : at;
  const team: Member[] = [me, { uid: "u2", username: "ada" }];
  const vercel = {
    signedIn,
    offline: false,
    acme: team,
    missing: 0,
    refused: false,
    startsLogin: false,
    leaving: Promise.resolve(),
  };
  const confirmed = Promise.withResolvers<undefined>();
  const ran: (readonly string[])[] = [];
  const opened: string[] = [];
  const views: CloudView[] = [];
  const ok = (value: unknown): ToolRun => ({
    exitCode: 0,
    stdout: JSON.stringify(value),
    stderr: "",
  });
  const runner = async (
    _tool: string,
    all: readonly string[],
    options?: RunOptions,
  ): Promise<ToolRun> => {
    const args = all.slice(2);
    ran.push(args);
    const [command, path] = args;
    if (vercel.offline) return { exitCode: 1, stdout: "", stderr: "Error: fetch failed" };
    if (command === "whoami") {
      if (vercel.startsLogin) {
        options?.onOutput?.(visit, "stderr");
        return untilAborted(options);
      }
      return vercel.signedIn
        ? ok({ username: "octocat" })
        : { ...ok({ loggedIn: false }), exitCode: 1 };
    }
    if (command === "logout") {
      await vercel.leaving;
      vercel.signedIn = false;
    }
    if (command === "login") {
      options?.onOutput?.(visit.slice(0, 30), "stderr");
      options?.onOutput?.(visit.slice(30), "stderr");
      await Promise.race([confirmed.promise, untilAborted(options)]);
      vercel.signedIn = true;
    }
    if (command === "api" && !vercel.signedIn) {
      options?.onOutput?.(visit, "stderr");
      return untilAborted(options);
    }
    if (path === "/v2/user") {
      return ok({ user: { id: me.uid, username: me.username, defaultTeamId: mine.id } });
    }
    if (path === "/v2/teams") return ok({ teams: [mine, acme] });
    const scope = args[args.indexOf("--scope") + 1];
    if (path !== `/v3/teams/${scope ?? ""}/members`)
      return { ...ok({}), exitCode: command === "api" ? 1 : 0 };
    if (path === "/v3/teams/team_mine/members") return ok({ members: [me] });
    if (path === "/v3/teams/team_acme/members") {
      if (vercel.refused) return { exitCode: 1, stdout: "", stderr: "Error: Forbidden (403)" };
      const from = Number(args.find((arg) => arg.startsWith("until="))?.slice(6) ?? 0);
      const next = from + 100 < vercel.acme.length ? from + 100 : null;
      return ok({
        members: vercel.acme.slice(from, from + 100),
        pagination: next === null ? {} : { hasNext: true, next },
        totalCount: vercel.acme.length + vercel.missing,
      });
    }
    return ok({});
  };
  const command = createVercel(home, runner);
  const check = vi.fn(() => Promise.resolve({ state: "ready", version: "69.4.0" } as const));
  const clock = { now: 0 };
  const { handlers, stopAll } = createCloudAccount({
    now: () => (clock.now += 2000),
    vercel: command,
    settings: createCloudSettings(home),
    kit: () => Promise.resolve({ version: "a".repeat(64), packed: "" }),
    repositoryOf: () => Promise.resolve("acme/shop"),
    web: { folder: home, isGuarded: () => Promise.resolve(true) },
    check,
    onNeeding: () => undefined,
    openAddress: (address) => {
      opened.push(address);
      return Promise.resolve();
    },
  });
  const owner = {
    id: 1,
    onGone: () => undefined,
    emit: (_event: string, view: unknown) => views.push(bridgeEvents["cloud.changed"].parse(view)),
  };
  const open = () => handlers["cloud.state"]({ look: true }, owner);
  const glance = () => handlers["cloud.state"]({}, owner);
  const reach = (state: CloudView["account"]["state"]) =>
    vi.waitFor(() => {
      const last = views.at(-1)?.account;
      if (last?.state !== state) throw new Error(`still ${last?.state ?? "nothing"}`);
      return last;
    });
  const shownTeam = async () => {
    const found = await reach("connected");
    return found.state === "connected" ? found.team : null;
  };
  return {
    home,
    check,
    glance,
    clock,
    command,
    confirmed,
    handlers,
    open,
    opened,
    owner,
    ran,
    reach,
    stopAll,
    team: shownTeam,
    vercel,
    views,
  };
}

describe("the Vercel account", () => {
  it("runs nothing before Settings, Cloud opens, unless this Satellite connected before", async () => {
    const first = await account();
    expect((await first.glance()).account).toEqual({ state: "signed-out", problem: null });
    expect([first.ran, first.check.mock.calls]).toEqual([[], []]);
    await first.open();
    await first.team();
    await first.stopAll();
    const again = await account({ at: first.home });
    await again.glance();
    await again.team();
    expect(again.ran[0]).toEqual(["whoami", "--format", "json"]);
    again.vercel.signedIn = false;
    await again.open();
    await again.reach("signed-out");
    await again.stopAll();
    const later = await account({ at: first.home });
    await later.glance();
    expect([later.ran, later.check.mock.calls]).toEqual([[], []]);
  });

  it("shows the code, opens its page again when asked and connects once it is confirmed", async () => {
    const { confirmed, handlers, open, opened, owner, reach, team } = await account({
      signedIn: false,
    });
    await open();
    await reach("signed-out");
    await handlers["cloud.connect"]({}, owner);
    await vi.waitFor(async () => {
      expect(await reach("signing-in")).toEqual({ state: "signing-in", code: "WXQK-7MPD" });
    });
    expect(opened).toEqual([]);
    await handlers["cloud.connect"]({}, owner);
    expect(opened).toEqual(["https://vercel.com/oauth/device?user_code=WXQK-7MPD"]);
    confirmed.resolve(undefined);
    expect(await team()).toMatchObject({ name: "octocat", plan: "hobby", others: [], more: 0 });
  });

  it("goes back to signed out when a sign-in is cancelled", async () => {
    const { handlers, open, owner, reach } = await account({ signedIn: false });
    await open();
    await reach("signed-out");
    await handlers["cloud.connect"]({}, owner);
    await reach("signing-in");
    await handlers["cloud.cancel"]({}, owner);
    expect(await reach("signed-out")).toEqual({ state: "signed-out", problem: null });
  });

  it("asks again about a shared team once the people on it change", async () => {
    const { handlers, open, owner, team, vercel } = await account();
    await open();
    await team();
    await handlers["cloud.team"]({ team: "team_acme", people: null }, owner);
    const shared = await team();
    expect(shared).toMatchObject({ name: "Acme", others: ["ada"], trusted: false });
    await handlers["cloud.team"]({ team: "team_acme", people: shared?.people ?? null }, owner);
    expect(await team()).toMatchObject({ trusted: true });
    vercel.acme = [me, { uid: "u3", username: "grace" }];
    await open();
    await vi.waitFor(async () => {
      expect(await team()).toMatchObject({ others: ["grace"], trusted: false });
    });
  });

  it("reads every page of a team, and trusts nobody it couldn't read", async () => {
    const { handlers, open, owner, team, vercel } = await account();
    await open();
    await team();
    vercel.acme = Array.from({ length: 150 }, (_one, index) =>
      index === 149 ? me : { uid: `p${String(index)}`, username: `person-${String(index)}` },
    );
    await handlers["cloud.team"]({ team: "team_acme", people: null }, owner);
    const large = await team();
    expect(large).toMatchObject({ more: 143, trusted: false });
    expect(large?.people).not.toBeNull();
    vercel.missing = 1;
    await handlers["cloud.team"]({ team: "team_acme", people: large?.people ?? null }, owner);
    expect(await team()).toMatchObject({ more: 144, people: null, trusted: false });
  });

  it("stays signed out when Settings opens while it signs out", async () => {
    const { handlers, open, owner, reach, team, vercel } = await account();
    await open();
    await team();
    const left = Promise.withResolvers<undefined>();
    vercel.leaving = left.promise;
    const leaving = handlers["cloud.sign-out"]({}, owner);
    await open();
    await expect(handlers["cloud.connect"]({}, owner)).rejects.toThrow("signing out");
    left.resolve(undefined);
    await leaving;
    expect(await reach("signed-out")).toEqual({ state: "signed-out", problem: null });
  });

  it("ends a waiting sign-in when Satellite quits", async () => {
    const { handlers, open, owner, reach, stopAll, vercel } = await account({ signedIn: false });
    await open();
    await reach("signed-out");
    await handlers["cloud.connect"]({}, owner);
    await stopAll();
    expect(vercel.signedIn).toBe(false);
    await expect(handlers["cloud.connect"]({}, owner)).rejects.toThrow();
  });

  it("starts one sign-in a second at most", async () => {
    const { clock, handlers, open, owner, reach } = await account({ signedIn: false });
    await open();
    await reach("signed-out");
    await handlers["cloud.connect"]({}, owner);
    await handlers["cloud.cancel"]({}, owner);
    clock.now -= 4000;
    await expect(handlers["cloud.connect"]({}, owner)).rejects.toMatchObject({ code: "limit" });
  });

  it("offers the other teams when one can't be read", async () => {
    const { handlers, open, owner, reach, team, vercel } = await account();
    await open();
    await team();
    vercel.refused = true;
    await handlers["cloud.team"]({ team: "team_acme", people: null }, owner);
    const found = await reach("connected");
    expect(found).toMatchObject({ team: null, teams: [{ name: "octocat" }, { name: "Acme" }] });
    expect(found.state === "connected" && found.problem).toContain("who is on Acme");
  });

  it("checks the team once for calls that come together, so none of them stops another", async () => {
    const { handlers, open, owner, ran, team } = await account();
    await open();
    await team();
    ran.length = 0;
    const wake = () =>
      handlers["cloud.act"](
        { copy: crypto.randomUUID(), act: "wake", unpushed: "", size: null, madeAt: 1, since: 1 },
        owner,
      );
    const answers = await Promise.allSettled([wake(), wake(), wake()]);
    for (const answer of answers) {
      expect(answer).toMatchObject({ reason: { message: "That cloud copy isn't on this team." } });
    }
    expect(ran.filter(([command]) => command === "whoami")).toHaveLength(1);
  });

  it("asks Vercel again after a read that failed, and only a real sign-out needs Connect", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const { handlers, open, owner, reach, team, vercel } = await account();
    await open();
    await team();
    const wake = () =>
      handlers["cloud.act"](
        { copy: crypto.randomUUID(), act: "wake", unpushed: "", size: null, madeAt: 1, since: 1 },
        owner,
      );
    vercel.offline = true;
    await expect(wake()).rejects.toThrow("couldn't check who is on that team");
    await reach("unread");
    await expect(wake()).rejects.toThrow("couldn't check who is on that team");
    vercel.offline = false;
    await expect(wake()).rejects.toThrow("That cloud copy isn't on this team.");
    await reach("connected");
    vercel.signedIn = false;
    await expect(wake()).rejects.toThrow("Connect Vercel and pick a team first.");
    await reach("signed-out");
    vercel.signedIn = true;
    await expect(wake()).rejects.toThrow("Connect Vercel and pick a team first.");
  });

  it("reads the account again by itself once a launch without a network is over", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const first = await account();
    await first.open();
    await first.team();
    await first.stopAll();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { glance, handlers, owner, ran, stopAll, vercel, views } = await account({
        at: first.home,
      });
      const state = () => views.at(-1)?.account.state;
      const until = (wanted: string) => vi.waitUntil(() => state() === wanted);
      vercel.offline = true;
      await glance();
      await until("unread");
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitUntil(() => ran.length === 2);
      vercel.offline = false;
      await vi.advanceTimersByTimeAsync(60_000);
      await until("connected");
      vercel.offline = true;
      await glance();
      await until("unread");
      vercel.offline = false;
      await handlers["cloud.sign-out"]({}, owner);
      expect(state()).toBe("signed-out");
      const asked = ran.length;
      await vi.advanceTimersByTimeAsync(180_000);
      expect([state(), ran.length]).toEqual(["signed-out", asked]);
      await stopAll();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops a call that would start a sign-in of its own", async () => {
    const { command } = await account({ signedIn: false });
    const asked = command.sender("team_mine")({ method: "GET", path: "/v2/user" });
    await expect(asked).rejects.toMatchObject({ status: 401 });
  });

  it("reads a whoami that starts a sign-in of its own as signed out", async () => {
    const { open, reach, vercel } = await account();
    vercel.startsLogin = true;
    await open();
    await reach("signed-out");
  });
});

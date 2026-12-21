import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./renew.ts";

const host = "satellite-acme.vercel.app";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("renew", () => {
  it("renews nothing unless Vercel's login stands in front of its address", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    const asked: string[] = [];
    vi.stubGlobal("fetch", (address: URL) => {
      asked.push(address.host);
      return Promise.resolve(new Response(null, { status: 200 }));
    });
    const request = new Request(`https://${host}/api/renew`, {
      method: "POST",
      headers: { host, "x-vercel-oidc-token": "token" },
    });
    expect((await POST(request)).status).toBe(503);
    expect(asked).toEqual([host]);
  });
});

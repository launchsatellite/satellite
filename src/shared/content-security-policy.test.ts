import { expect, it } from "vitest";
import { webSecurityPolicy } from "./content-security-policy.ts";

it("opens the web app's page to nothing but itself and inline style", () => {
  const policy = new Map(
    webSecurityPolicy()
      .split("; ")
      .map((part) => [part.slice(0, part.indexOf(" ")), part.slice(part.indexOf(" ") + 1)]),
  );
  expect(policy.get("default-src")).toBe("'none'");
  expect(policy.get("script-src")).toBe("'self'");
  expect(policy.get("connect-src")).toBe("'self'");
  for (const closed of ["base-uri", "form-action", "frame-ancestors", "object-src"]) {
    expect(policy.get(closed), closed).toBe("'none'");
  }
  const loose = [...policy].filter(([, from]) => /unsafe|\*|\w+:\/\//.test(from));
  expect(loose).toEqual([["style-src", "'self' 'unsafe-inline'"]]);
});

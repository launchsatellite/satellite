import { createCloudClient } from "../cloud/cloud-client.ts";
import { renewCopy } from "../cloud/copy-renewal.ts";
import { behindLogin } from "./guard.ts";
import { fetchSender, projectPass } from "./vercel-fetch.ts";

export async function POST(request: Request): Promise<Response> {
  try {
    await behindLogin(request);
  } catch {
    console.error("Satellite renewed nothing, since it couldn't see the Vercel login");
    return new Response(null, { status: 503 });
  }
  const pass = projectPass(request.headers.get("x-vercel-oidc-token"));
  const client = createCloudClient(fetchSender(pass), pass.project);
  const on = (await client.list()).filter(({ kind, state }) => kind !== "base" && state === "on");
  const done = await Promise.allSettled(on.map((copy) => renewCopy(client, copy)));
  const count = (wanted: string) =>
    done.filter((one) => one.status === "fulfilled" && one.value === wanted).length;
  const failed = done.filter(({ status }) => status === "rejected").length;
  console.log(
    `Kept ${String(count("kept"))}, stopped ${String(count("stopped"))}, failed ${String(failed)}`,
  );
  return new Response(null, { status: failed === 0 ? 204 : 500 });
}

import { setTimeout as delay } from "node:timers/promises";
import { drivenByVerify } from "../window/verification.ts";

const answerMs = 15_000;
const tries = 3;
const pauseMs = 2000;

export async function isGuardedByVercel(host: string): Promise<boolean> {
  if (drivenByVerify()) return true;
  for (let turn = 1; ; turn += 1) {
    try {
      const answer = await fetch(`https://${host}/`, {
        redirect: "manual",
        credentials: "omit",
        signal: AbortSignal.timeout(answerMs),
      });
      await answer.body?.cancel();
      if (answer.status === 429 || answer.status >= 500) {
        throw new Error(`The address answered ${String(answer.status)}.`);
      }
      const to = URL.parse(answer.headers.get("location") ?? "");
      const login = to?.origin === "https://vercel.com" && to.pathname.startsWith("/sso");
      return answer.status === 401 || (answer.status === 302 && login);
    } catch (error) {
      if (turn === tries) throw error;
      await delay(pauseMs);
    }
  }
}

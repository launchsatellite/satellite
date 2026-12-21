import { setTimeout as delay } from "node:timers/promises";
import { app } from "electron";
import { asksForLogin } from "../../cloud/vercel-login.ts";
import { drivenByVerify } from "../window/verification.ts";

const answerMs = 15_000;
const tries = 3;
const pauseMs = 2000;

export async function isGuardedByVercel(host: string): Promise<boolean> {
  if (!app.isPackaged && drivenByVerify()) return true;
  for (let turn = 1; ; turn += 1) {
    try {
      return await asksForLogin(host, answerMs);
    } catch (error) {
      if (turn === tries) throw error;
      await delay(pauseMs);
    }
  }
}

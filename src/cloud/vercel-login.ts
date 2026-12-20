export async function asksForLogin(host: string, timeoutMs: number): Promise<boolean> {
  const answer = await fetch(new URL(`https://${host}/`), {
    redirect: "manual",
    credentials: "omit",
    signal: AbortSignal.timeout(timeoutMs),
  });
  await answer.body?.cancel();
  if (answer.status === 429 || answer.status >= 500) {
    throw new Error(`The address answered ${String(answer.status)}.`);
  }
  const to = URL.parse(answer.headers.get("location") ?? "");
  const login = to?.origin === "https://vercel.com" && to.pathname.startsWith("/sso");
  return answer.status === 302 && login;
}

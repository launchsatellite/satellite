import { z } from "zod";

export type TerminalPass = Readonly<z.output<typeof terminalPass>>;

const terminalUrl = /^wss:\/\/[a-z0-9-]+\.vercel\.run\//;

export const terminalPass = z.object({
  url: z.string().max(2048).regex(terminalUrl),
  token: z.string().regex(/^[A-Za-z0-9._~-]{16,512}$/),
});

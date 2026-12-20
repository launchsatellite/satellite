import { z } from "zod";

export type WebInterface = Readonly<z.output<typeof webInterface>>;

const storedAs = "satellite.web.1";
const webInterface = z.strictObject({
  copy: z.uuid().nullable(),
  sidebar: z.boolean(),
  rail: z.boolean(),
});
const usual: WebInterface = { copy: null, sidebar: true, rail: true };

export function readInterface(storage: () => Pick<Storage, "getItem">): WebInterface {
  try {
    const text = storage().getItem(storedAs);
    return text === null ? usual : (webInterface.safeParse(JSON.parse(text)).data ?? usual);
  } catch {
    return usual;
  }
}

export function keepInterface(storage: () => Pick<Storage, "setItem">, next: WebInterface): void {
  try {
    storage().setItem(storedAs, JSON.stringify(webInterface.parse(next)));
  } catch {
    return;
  }
}

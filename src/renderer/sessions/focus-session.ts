import { z } from "zod";

export const focusSessionEvent = "satellite:focus-session";

const focusDetail = z.object({ terminalId: z.string() });

export function focusedTerminal(event: Event): string | undefined {
  if (!(event instanceof CustomEvent)) return undefined;
  return focusDetail.safeParse(event.detail).data?.terminalId;
}

export function focusSession(terminalId: string): void {
  window.dispatchEvent(new CustomEvent(focusSessionEvent, { detail: { terminalId } }));
}

export const promptSessionEvent = "satellite:prompt-session";

export type PromptAnswer = "taken" | "closed" | "unready";

const promptDetail = z.object({
  terminalId: z.string(),
  text: z.string(),
  onDone: z.custom<(answer: PromptAnswer) => void>((value) => typeof value === "function"),
});

export function promptedTerminal(event: Event): z.output<typeof promptDetail> | undefined {
  if (!(event instanceof CustomEvent)) return undefined;
  return promptDetail.safeParse(event.detail).data;
}

export function promptSession(terminalId: string, text: string): PromptAnswer {
  let taken: PromptAnswer = "closed";
  const onDone = (answer: PromptAnswer) => {
    taken = answer;
  };
  window.dispatchEvent(
    new CustomEvent(promptSessionEvent, { detail: { terminalId, text, onDone } }),
  );
  return taken;
}

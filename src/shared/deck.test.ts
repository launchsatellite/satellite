import { expect, it } from "vitest";
import { z } from "zod";
import { deckCopyId, deckId, inDeck, isDeck, isDeckCopy } from "./deck.ts";

it("tells the Deck on this computer from its cloud copy, both ids the bridge takes", () => {
  for (const id of [deckId, deckCopyId]) {
    expect(z.uuid().safeParse(id).success).toBe(true);
    expect(inDeck(id)).toBe(true);
  }
  expect([isDeck(deckCopyId), isDeckCopy(deckId)]).toEqual([false, false]);
});

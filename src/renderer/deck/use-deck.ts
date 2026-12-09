import { useCallback, useState } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import type { Notify } from "../ui/toast.tsx";
import { deckView } from "./deck-view.ts";

export function useDeck(notify: Notify): {
  deck: ProjectView | undefined;
  open: () => Promise<boolean>;
  reveal: () => void;
} {
  const [deck, setDeck] = useState<ProjectView>();
  const open = useCallback(async () => {
    const answer = await invoke("deck.prepare", {});
    if (!answer.ok) {
      notify(answer.error.message, "error");
      return false;
    }
    setDeck((current) =>
      current?.folder === answer.value.folder ? current : deckView(answer.value.folder),
    );
    return true;
  }, [notify]);
  const reveal = useCallback(() => {
    void invoke("deck.reveal", {}).then((answer) => {
      if (!answer.ok) notify(answer.error.message, "error");
    });
  }, [notify]);
  return { deck, open, reveal };
}

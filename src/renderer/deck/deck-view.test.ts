import { describe, expect, it } from "vitest";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { deckRef } from "../../shared/deck.ts";
import { repeatedNames } from "../../shared/project-names.ts";
import { rowName } from "../inbox/inbox.ts";
import { workspaceLabel } from "../projects/use-projects.ts";
import { closingPlace } from "../sessions/closing-place.ts";
import { deckView, placesOf, placesWords } from "./deck-view.ts";

const deck = deckView("~/.satellite/deck");
const repo: ProjectView = {
  ...deckView("/code/repo"),
  id: "8f1c2a0e-1d2b-4c3d-9e4f-5a6b7c8d9e0f",
  name: "repo",
  parent: "code",
};

describe("the Deck among the places", () => {
  it("comes first, and waits for the project list", () => {
    expect(placesOf([repo], deck)?.map(({ name }) => name)).toEqual(["Deck", "repo"]);
    expect(placesOf([repo], undefined)?.map(({ name }) => name)).toEqual(["repo"]);
    expect(placesOf(undefined, deck)).toBeUndefined();
  });

  it("is named Deck alone, with no project after it", () => {
    const [main] = deck.workspaces;
    if (main === undefined) throw new Error("the Deck has no workspace");
    expect(workspaceLabel(deck, main)).toBe("Deck");
    expect(rowName("Deck", "", "Claude Code needs you.")).toBe("Deck. Claude Code needs you.");
    expect(closingPlace(deckRef, { projectId: repo.id, workspace: "main" }, [deck, repo])).toBe(
      "Deck",
    );
    expect(closingPlace(deckRef, deckRef, [deck, repo])).toBeUndefined();
  });

  it("counts the Deck apart from the projects", () => {
    expect(placesWords([repo.id, repo.id])).toBe("1 project");
    expect(placesWords([deck.id])).toBe("the Deck");
    expect(placesWords([deck.id, repo.id, "other"])).toBe("2 projects and the Deck");
  });

  it("never makes a project named Deck read as repeated", () => {
    expect(repeatedNames([deck, { ...repo, name: "Deck" }]).size).toBe(0);
  });
});

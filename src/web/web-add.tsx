import { useEffect, useId, useState, type ReactNode } from "react";
import { isFree } from "../cloud/act-rules.ts";
import { deckId } from "../cloud/cloud-copy.ts";
import { isWithin, newNetwork } from "../cloud/network.ts";
import type { WebBase } from "../cloud/web-calls.ts";
import { invoke } from "../renderer/bridge/bridge-client.ts";
import {
  CopyForm,
  copyFor,
  emptyDraft,
  Field,
  Waiting,
} from "../renderer/cloud/add-cloud-copy.tsx";
import { Button } from "../renderer/ui/button.tsx";
import { Input } from "../renderer/ui/input.tsx";
import type { Notify } from "../renderer/ui/toast.tsx";
import { Page } from "../renderer/window/page.tsx";
import type { BridgeResult } from "../shared/bridge-contract.ts";
import { visibleText } from "../shared/visible-text.ts";
import type { CopyFollower, Followed } from "./copy-follower.ts";
import { repositoryFrom } from "./github-text.ts";
import { webEdges, webFrame } from "./web-frame.ts";
import type { WebPlaces } from "./web-places.ts";

const lookAfterMs = [2000, 6000, 12_000];
const giveUpMs = 20_000;

function Problem({ message, testId }: { message: string; testId: string }) {
  return (
    <p role="alert" data-testid={testId} className="text-[12px] break-words text-danger">
      {visibleText(message)}
    </p>
  );
}

export function WebAdd({
  follower,
  followed: { copies, adding },
  places,
  start,
  notify,
}: {
  follower: CopyFollower;
  followed: Followed;
  places: WebPlaces;
  start: ReactNode;
  notify: Notify;
}) {
  const fieldId = useId();
  const listed = copies ?? [];
  const copyOf = (name: string) =>
    name === deckId ? listed.find(({ repository }) => repository === null) : copyFor(listed, name);
  const isAdding = adding?.problem === null;
  const [base, setBase] = useState<BridgeResult<WebBase> | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [isWrong, setIsWrong] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  const [cut, setCut] = useState(() => (adding === null ? places.adding() : null));
  const [wanted, setWanted] = useState(isAdding ? adding.name : cut);
  const [text, setText] = useState(() => {
    const last = adding?.name ?? cut ?? deckId;
    return last === deckId || (!isAdding && copyOf(last) !== undefined) ? "" : last;
  });
  const isBusy = isAdding || cut !== null;

  useEffect(() => {
    if (base !== null) return;
    let current = true;
    void follower.base().then((answer) => {
      if (current) setBase(answer);
    });
    return () => {
      current = false;
    };
  }, [follower, base]);

  useEffect(() => {
    if (cut === null) return;
    const looks = lookAfterMs.map((ms) => setTimeout(follower.lookAgain, ms));
    const end = setTimeout(() => {
      places.keepAdding(null);
      setCut(null);
      setMissing(cut);
    }, giveUpMs);
    return () => {
      for (const one of [...looks, end]) clearTimeout(one);
    };
  }, [cut, follower, places]);

  const found = wanted === null || isAdding ? undefined : copyOf(wanted);
  const isSafe = wanted !== deckId || (found !== undefined && isWithin(found.network, newNetwork));
  const made = isSafe ? found?.id : undefined;
  useEffect(() => {
    if (made !== undefined) places.swap({ page: "copy", copy: made, workspace: "main" });
  }, [made, places]);

  const repository = repositoryFrom(text);
  const taken = repository === null ? undefined : copyOf(repository);
  const problemOf = (name: string | null) => {
    if (name === null) return null;
    if (adding?.name === name) return adding.problem;
    return missing === name
      ? "The page loaded again before that copy showed. Add it again if it isn't in your list."
      : null;
  };
  const add = (name: string, ask: () => Promise<BridgeResult<unknown>>) => {
    setMissing(null);
    setWanted(name);
    places.keepAdding(name);
    void ask().then((answer) => {
      if (answer.ok || follower.read().adding?.isUnsure === true) return;
      if (places.read().page === "add") places.keepAdding(null);
      else notify(answer.error.message, "error");
    });
  };

  const deckProblem = problemOf(deckId);

  const body = () => {
    if (base === null) return <Waiting message="Reading your base sandbox" />;
    const problem = base.ok
      ? base.value.ready
        ? null
        : "Set up the base sandbox in Satellite on your computer first, in Settings, Cloud. Every copy starts from it."
      : base.error.message;
    if (!base.ok || problem !== null) {
      return (
        <Waiting message={visibleText(problem ?? "")}>
          <Button
            testId="web-add-again"
            onClick={() => {
              setBase(null);
            }}
          >
            Look again
          </Button>
        </Waiting>
      );
    }
    return (
      <>
        <CopyForm
          repository={
            <div className="flex flex-col items-start gap-2">
              <label htmlFor={fieldId} className="text-[13px] font-semibold text-fg">
                Repository
              </label>
              <Input
                id={fieldId}
                testId="web-add-repository"
                className="w-full font-mono pointer-coarse:text-[16px]"
                value={text}
                maxLength={500}
                placeholder="acme/shop"
                inputMode="url"
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                readOnly={isBusy}
                aria-invalid={isWrong}
                onChange={(event) => {
                  setText(event.target.value);
                  setIsWrong(false);
                  setWanted(null);
                }}
              />
              {taken !== undefined && !isBusy ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p role="status" data-testid="web-add-taken" className="text-[12px] text-fg2">
                    That repository already has a cloud copy.
                  </p>
                  <Button
                    variant="secondary"
                    size="small"
                    testId="web-add-open"
                    onClick={() => {
                      places.go({ page: "copy", copy: taken.id, workspace: "main" });
                    }}
                  >
                    Open it
                  </Button>
                </div>
              ) : isWrong ? (
                <Problem
                  testId="web-add-wrong"
                  message="Type a repository on github.com as owner/name, or paste its address."
                />
              ) : (
                <p className="text-[12px] text-dim">
                  Its owner and name, or its address on GitHub. Cloned fresh, so work you
                  haven&apos;t pushed stays on your computer.
                </p>
              )}
            </div>
          }
          installed={base.value.agents}
          pro={!isFree(base.value.plan)}
          draft={draft}
          onDraft={setDraft}
          busy={isBusy}
          busyNote={
            isAdding
              ? "Starting from your base sandbox. This takes a few seconds."
              : "Looking for the copy you added before this page loaded again."
          }
          locked={taken !== undefined}
          problem={problemOf(repository)}
          onAdd={(choices) => {
            if (repository === null) {
              setIsWrong(true);
              document.getElementById(fieldId)?.focus();
              return;
            }
            add(repository, () => invoke("cloud.add", { repository, ...choices }));
          }}
        />
        {(copyOf(deckId) === undefined || deckProblem !== null) && (
          <div className="mt-2 border-t border-line pt-6">
            <Field
              label="The Deck"
              hint="Your room outside projects, in a sandbox of its own with no repository. Its files are kept until you remove it."
            >
              <Button
                variant="secondary"
                testId="web-add-deck"
                disabled={isBusy || copyOf(deckId) !== undefined}
                onClick={() => {
                  add(deckId, () => invoke("cloud.add-deck", {}));
                }}
              >
                Add the Deck
              </Button>
              {deckProblem !== null && (
                <Problem testId="web-add-deck-problem" message={deckProblem} />
              )}
            </Field>
          </div>
        )}
      </>
    );
  };

  return (
    <Page
      here="Add a project"
      title="Add a project"
      lead="Its own sandbox in your Vercel account, where agents keep working while your computer is off."
      testId="web-add"
      returnTo="web-add-project"
      onBack={places.back}
      frame={webFrame}
      edges={webEdges}
      focusFirst="[data-testid='web-add-back']"
      start={start}
    >
      {body()}
    </Page>
  );
}

import { useSyncExternalStore } from "react";
import type { WebCopy } from "../cloud/web-calls.ts";
import { Row } from "../renderer/cloud/cloud-card.tsx";
import { stateNames } from "../renderer/cloud/cloud-words.ts";
import { Twin } from "../renderer/ui/twin.tsx";
import { visibleText } from "../shared/visible-text.ts";
import type { CopyFollower } from "./copy-follower.ts";
import { LoginEnded, NoCopies, ProblemBanner, WebClosed } from "./web-states.tsx";

function nameOf({ kind, repository }: WebCopy): string {
  if (kind === "deck") return "Deck";
  return repository === null ? "A copy Satellite can't name" : visibleText(repository);
}

function Copies({ copies }: { copies: readonly WebCopy[] }) {
  return (
    <section className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-2 px-4 py-6">
        <h1 className="text-[11px] font-semibold text-dim">Cloud copies</h1>
        <div
          data-testid="web-copies"
          className="overflow-hidden rounded-[10px] border border-line bg-raised"
        >
          {copies.map((copy) => (
            <Row
              key={copy.id}
              testId="web-copy"
              pixel={copy.state === "failed" ? "needs-you" : "idle"}
              name={nameOf(copy)}
              detail={`${stateNames[copy.state]}. ${String(copy.size)} vCPU, sleeps when quiet for ${copy.quiet}.`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function Centre({ follower }: { follower: CopyFollower }) {
  const { copies, problem, canAsk } = useSyncExternalStore(follower.subscribe, follower.read);
  if (problem?.kind === "login") return <LoginEnded />;
  if (problem?.kind === "closed") {
    return <WebClosed message={problem.message} canAsk={canAsk} onAgain={follower.again} />;
  }
  return (
    <>
      {problem !== null && <ProblemBanner problem={problem} />}
      {copies === null ? (
        <p
          role="status"
          data-testid="web-reading"
          className="grid flex-1 place-items-center text-[14px] text-fg2"
        >
          {problem === null ? "Reading your cloud copies" : "Your cloud copies show here soon"}
        </p>
      ) : copies.length === 0 ? (
        <NoCopies />
      ) : (
        <Copies copies={copies} />
      )}
    </>
  );
}

export function WebPage({ follower }: { follower: CopyFollower }) {
  return (
    <div
      data-testid="app-window"
      className="flex h-dvh flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
    >
      <header className="flex h-12 flex-none items-center gap-2 border-b border-line px-4">
        <Twin height={18} />
        <span className="font-display text-[18px] font-bold max-[699px]:sr-only">satellite</span>
      </header>
      <main className="flex min-h-0 flex-1 flex-col">
        <Centre follower={follower} />
      </main>
    </div>
  );
}

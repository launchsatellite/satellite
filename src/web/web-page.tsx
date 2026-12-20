import { useCallback, useState, useSyncExternalStore } from "react";
import { Toast } from "../renderer/ui/toast.tsx";
import { Twin } from "../renderer/ui/twin.tsx";
import type { CopyFollower } from "./copy-follower.ts";
import { WebCopies } from "./web-copies.tsx";
import { LoginEnded, NoCopies, ProblemBanner, WebClosed } from "./web-states.tsx";

function Centre({
  follower,
  onProblem,
}: {
  follower: CopyFollower;
  onProblem: (message: string) => void;
}) {
  const followed = useSyncExternalStore(follower.subscribe, follower.read);
  const { copies, unnamed, problem, canAsk } = followed;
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
      ) : copies.length + unnamed.length === 0 ? (
        <NoCopies />
      ) : (
        <WebCopies follower={follower} followed={followed} onProblem={onProblem} />
      )}
    </>
  );
}

export function WebPage({ follower }: { follower: CopyFollower }) {
  const [said, setSaid] = useState<{ message: string } | null>(null);
  const dismiss = useCallback(() => {
    setSaid(null);
  }, []);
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
        <Centre
          follower={follower}
          onProblem={(message) => {
            setSaid({ message });
          }}
        />
      </main>
      <div role="status" data-stays-live="" className="absolute">
        {said !== null && <Toast message={said.message} tone="error" onDismiss={dismiss} />}
      </div>
    </div>
  );
}

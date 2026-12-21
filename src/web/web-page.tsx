import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useAgentChoices } from "../renderer/agents/agents-context.tsx";
import { useSessions } from "../renderer/sessions/use-sessions.ts";
import { Toast, type Notify, type ToastAction, type ToastTone } from "../renderer/ui/toast.tsx";
import { Twin } from "../renderer/ui/twin.tsx";
import type { CloudCopyView } from "../shared/bridge-contract.ts";
import type { CopyFollower } from "./copy-follower.ts";
import { useCopyActs } from "./use-copy-acts.ts";
import { WebCopies } from "./web-copies.tsx";
import { WebCopyPage } from "./web-copy-page.tsx";
import { LoginBanner, LoginEnded, NoCopies, ProblemBanner, WebClosed } from "./web-states.tsx";

interface Said {
  readonly message: string;
  readonly tone: ToastTone;
  readonly action: ToastAction | undefined;
}

const noCopies: readonly CloudCopyView[] = [];

function Centre({ follower, notify }: { follower: CopyFollower; notify: Notify }) {
  const followed = useSyncExternalStore(follower.subscribe, follower.read);
  const { copies, unnamed, opened, problem, canAsk, pro } = followed;
  const acts = useCopyActs(follower, notify);
  const sessions = useSessions(notify, useAgentChoices(), copies ?? noCopies);
  const [chosen, setChosen] = useState<string | null>(null);
  const copy = copies?.find(({ id }) => id === chosen);
  const front = copy?.id ?? null;
  useEffect(() => {
    follower.follow(front);
  }, [follower, front]);
  if (problem?.kind === "closed") {
    return <WebClosed message={problem.message} canAsk={canAsk} onAgain={follower.again} />;
  }
  if (problem?.kind === "login" && copy === undefined) return <LoginEnded />;
  return (
    <>
      {problem?.kind === "login" && <LoginBanner />}
      {problem !== null && <ProblemBanner problem={problem} />}
      {copy !== undefined ? (
        <WebCopyPage
          key={copy.id}
          copy={copy}
          isOpened={opened.has(copy.id)}
          pro={pro}
          sessions={sessions}
          acts={acts}
          notify={notify}
          onBack={() => {
            acts.ask(null);
            setChosen(null);
          }}
        />
      ) : copies === null ? (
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
        <WebCopies followed={followed} acts={acts} onOpen={setChosen} />
      )}
    </>
  );
}

export function WebPage({ follower }: { follower: CopyFollower }) {
  const [said, setSaid] = useState<Said | null>(null);
  const dismiss = useCallback(() => {
    setSaid(null);
  }, []);
  const notify = useCallback<Notify>((message, tone, action) => {
    setSaid({ message, tone, action });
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
        <Centre follower={follower} notify={notify} />
      </main>
      <div role="status" data-stays-live="" className="absolute">
        {said !== null && (
          <Toast message={said.message} tone={said.tone} action={said.action} onDismiss={dismiss} />
        )}
      </div>
    </div>
  );
}

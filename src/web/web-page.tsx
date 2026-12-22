import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { LooksProvider } from "../renderer/looks/project-looks.tsx";
import { cloudPlace } from "../renderer/cloud/cloud-places.ts";
import { Toast, type Notify, type ToastAction, type ToastTone } from "../renderer/ui/toast.tsx";
import { Twin } from "../renderer/ui/twin.tsx";
import { KeyStrip } from "./key-strip.tsx";
import type { CopyFollower } from "./copy-follower.ts";
import { terminalInput, useSoftKeyboard } from "./soft-keyboard.ts";
import type { WebPlaces } from "./web-places.ts";
import { LoginEnded, ProblemBanner, UpdatedBanner, WebClosed } from "./web-states.tsx";
import { useIsOutdated } from "./web-version.ts";
import { WebWindow } from "./web-window.tsx";

interface Said {
  readonly message: string;
  readonly tone: ToastTone;
  readonly action: ToastAction | undefined;
}

const noOwner = () => undefined;

function Centre({
  follower,
  places,
  notify,
}: {
  follower: CopyFollower;
  places: WebPlaces;
  notify: Notify;
}) {
  const followed = useSyncExternalStore(follower.subscribe, follower.read);
  const place = useSyncExternalStore(places.subscribe, places.read);
  const { copies, problem, canAsk } = followed;
  const isCopyOpen = place.page === "copy" && copies?.some(({ id }) => id === place.copy) === true;
  if (copies !== null && problem?.kind !== "closed" && (problem?.kind !== "login" || isCopyOpen)) {
    return (
      <LooksProvider
        projects={undefined}
        copies={copies.map(cloudPlace)}
        ownerOf={noOwner}
        notify={notify}
      >
        <WebWindow
          follower={follower}
          followed={followed}
          copies={copies}
          places={places}
          place={place}
          notify={notify}
        />
      </LooksProvider>
    );
  }
  return (
    <>
      <header className="flex h-12 flex-none items-center gap-2 border-b border-line px-4 phone:h-13 phone:border-b-0">
        <Twin height={18} />
        <span className="font-display text-[18px] font-bold phone:sr-only">satellite</span>
      </header>
      <main className="flex min-h-0 flex-1 flex-col">
        {problem?.kind === "login" ? (
          <LoginEnded />
        ) : problem?.kind === "closed" ? (
          <WebClosed message={problem.message} canAsk={canAsk} onAgain={follower.again} />
        ) : (
          <>
            {problem !== null && <ProblemBanner problem={problem} />}
            <p
              role="status"
              data-testid="web-reading"
              className="grid flex-1 place-items-center text-[14px] text-fg2"
            >
              {problem === null ? "Reading your cloud copies" : "Your cloud copies show here soon"}
            </p>
          </>
        )}
      </main>
    </>
  );
}

export function WebPage({ follower, places }: { follower: CopyFollower; places: WebPlaces }) {
  const [said, setSaid] = useState<Said | null>(null);
  const dismiss = useCallback(() => {
    setSaid(null);
  }, []);
  const notify = useCallback<Notify>((message, tone, action) => {
    setSaid({ message, tone, action });
  }, []);
  const isOutdated = useIsOutdated();
  const keyboard = useSoftKeyboard();
  const hasStrip = keyboard?.isInTerminal === true;
  const room = hasStrip ? keyboard.height : null;
  useEffect(() => {
    if (room === null) return;
    const frame = requestAnimationFrame(() => {
      terminalInput()?.closest(".xterm")?.scrollIntoView({ block: "nearest" });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [room]);
  return (
    <div
      data-testid="app-window"
      style={
        keyboard === null
          ? undefined
          : {
              height: keyboard.height,
              paddingBottom: 0,
              transform: `translateY(${String(keyboard.top)}px)`,
            }
      }
      className="flex h-dvh flex-col bg-win pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-fg"
    >
      {isOutdated && <UpdatedBanner />}
      <Centre follower={follower} places={places} notify={notify} />
      <div
        role="status"
        data-stays-live=""
        className={hasStrip ? "relative z-[60] flex-none translate-0" : "absolute"}
      >
        {said !== null && (
          <Toast message={said.message} tone={said.tone} action={said.action} onDismiss={dismiss} />
        )}
      </div>
      {hasStrip && <KeyStrip notify={notify} />}
    </div>
  );
}

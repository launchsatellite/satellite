import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useAgentChoices } from "../renderer/agents/agents-context.tsx";
import { CloudActDialog } from "../renderer/cloud/cloud-act-dialog.tsx";
import { cloudPlace } from "../renderer/cloud/cloud-places.ts";
import { CopySettings } from "../renderer/cloud/copy-settings.tsx";
import type { CopyAct } from "../renderer/cloud/cloud-words.ts";
import { createCommandRegistry } from "../renderer/commands/command-registry.ts";
import { CommandButton, CommandsProvider } from "../renderer/commands/commands-context.tsx";
import { dismissKey, inboxReasons, inboxRows, type InboxReason } from "../renderer/inbox/inbox.ts";
import { InboxPage, inboxCount } from "../renderer/inbox/inbox-page.tsx";
import { useProcesses } from "../renderer/processes/use-processes.ts";
import { workspaceLabel } from "../renderer/projects/use-projects.ts";
import { holderOf } from "../renderer/projects/workspace-groups.ts";
import { panelHeaderId, type PanelId } from "../renderer/rail/rail-panels.ts";
import { useRailPanels } from "../renderer/rail/use-rail-panels.ts";
import { liveIn, turnEnded, useSessions } from "../renderer/sessions/use-sessions.ts";
import { DialogShell } from "../renderer/ui/dialog.tsx";
import type { Notify } from "../renderer/ui/toast.tsx";
import { railFoldsBelow } from "../renderer/window/columns.ts";
import { TopRow } from "../renderer/window/top-row.tsx";
import {
  interfaceLimits,
  type CloudCopyView,
  type WorkspaceRef,
} from "../shared/bridge-contract.ts";
import type { CopyFollower, Followed } from "./copy-follower.ts";
import { PhoneCopyBar, PhoneCopySheet } from "./phone-copy.tsx";
import { PhoneProjects } from "./phone-projects.tsx";
import { WebAdd } from "./web-add.tsx";
import { useBackCloses, useIsPhone } from "./use-back-closes.ts";
import { useCopyActs } from "./use-copy-acts.ts";
import { useSeenTurns } from "./use-seen-turns.ts";
import { WebCopies } from "./web-copies.tsx";
import { WebCopyPage } from "./web-copy-page.tsx";
import { webEdges, webFrame } from "./web-frame.ts";
import { keepInterface, readInterface, type WebInterface } from "./web-interface.ts";
import type { WebPlace, WebPlaces } from "./web-places.ts";
import { useRailReads } from "./web-rail-reads.tsx";
import { WebRail } from "./web-rail.tsx";
import { WebCopySettings, WebSettings } from "./web-settings.tsx";
import { WebSidebar } from "./web-sidebar.tsx";
import { LoginBanner, NoCopies, ProblemBanner } from "./web-states.tsx";
import { showWebTheme } from "./web-theme.ts";

const onlyCloud: ReadonlySet<PanelId> = new Set(["cloud"]);
const storage = () => window.localStorage;

function onResize(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  return () => {
    window.removeEventListener("resize", listener);
  };
}

function focusSoon(...testIds: string[]): void {
  requestAnimationFrame(() => {
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    testIds
      .map((id) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`))
      .find((element) => element !== null)
      ?.focus();
  });
}

function placeHere(place: WebPlace, copies: readonly CloudCopyView[]) {
  if (place.page !== "copy") return undefined;
  const copy = copies.find(({ id }) => id === place.copy);
  if (copy === undefined) return undefined;
  const project = cloudPlace(copy);
  const workspace =
    project.workspaces.find(({ key }) => key === place.workspace) ??
    project.workspaces.find(({ key }) => key === "main");
  return workspace && { copy, project, workspace };
}

export function WebWindow({
  follower,
  followed,
  copies,
  places,
  place,
  notify,
}: {
  follower: CopyFollower;
  followed: Followed;
  copies: readonly CloudCopyView[];
  places: WebPlaces;
  place: WebPlace;
  notify: Notify;
}) {
  const { unnamed, opened, problem, pro, plan } = followed;
  const width = useSyncExternalStore(onResize, () => window.innerWidth);
  const isPhone = useIsPhone();
  const [kept, setKept] = useState(() => readInterface(storage));
  const [drawer, setDrawer] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const newSessionRef = useRef<(() => void) | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const keep = useCallback((change: Partial<WebInterface>) => {
    setKept((current) => ({ ...current, ...change }));
  }, []);
  const acts = useCopyActs(follower, notify);
  const sessions = useSessions(notify, useAgentChoices(), copies);

  const here = useMemo(() => placeHere(place, copies), [place, copies]);
  const copyId = here?.copy.id ?? null;
  const key = here?.workspace.key ?? "main";
  const tunedId = place.page === "copy-settings" ? place.copy : null;
  const tuned = copies.find(({ id, repository }) => id === tunedId && repository !== null);
  const followedId = copyId ?? tuned?.id ?? null;
  const isReady = here !== undefined && opened.has(here.copy.id);
  const ref = useMemo<WorkspaceRef | null>(
    () => (copyId === null ? null : { projectId: copyId, workspace: key }),
    [copyId, key],
  );
  const { go, back, forget, swap } = places;
  const isFallback = place.page === "copy" && place.workspace !== key;
  const select = useCallback(
    ({ projectId, workspace }: WorkspaceRef) => {
      setDrawer(null);
      const next = { page: "copy", copy: projectId, workspace } as const;
      if (isFallback && projectId === copyId && workspace === key) swap(next);
      else go(next);
    },
    [go, swap, isFallback, copyId, key],
  );
  useEffect(() => {
    follower.follow(followedId);
  }, [follower, followedId]);
  const isGone = (place.page === "copy" || tunedId !== null) && followedId === null;
  useEffect(() => {
    if (isGone) forget();
  }, [isGone, forget]);
  const isMissing =
    place.page === "copy" && isReady && here.copy.workspaces.length > 0 && place.workspace !== key;
  useEffect(() => {
    if (isMissing && copyId !== null) swap({ page: "copy", copy: copyId, workspace: key });
  }, [isMissing, copyId, key, swap]);
  const isInbox = place.page === "inbox";
  const isSettings = place.page === "settings";
  const isAdd = place.page === "add";
  const isAside = isInbox || isAdd || isSettings;
  useEffect(() => {
    const copy = isAside ? readInterface(storage).copy : followedId;
    keepInterface(storage, { ...kept, copy });
  }, [kept, isAside, followedId]);
  useSeenTurns(sessions, isReady ? ref : null);

  const hasSidebar = !isPhone;
  const isWide = !isPhone && width >= railFoldsBelow;
  const sidebarShown = hasSidebar && kept.sidebar;
  const railBeside = isWide && kept.rail && here !== undefined;
  const drawerShown = drawer !== null && drawer === copyId && !isWide;
  if (drawer !== null && !drawerShown) setDrawer(null);
  useEffect(() => {
    if (!drawerShown && !railBeside) return;
    return () => {
      focusSoon("rail-hide", "rail-show", "web-home", "inbox-page-back", "cloud-copy-open");
    };
  }, [drawerShown, railBeside]);

  const sheetShown = sheet && !hasSidebar && here !== undefined;
  const isList = !isAside && followedId === null;
  const askedCopy = copies.find(
    ({ id, madeAt, since }) =>
      id === acts.asked?.id && madeAt === acts.asked.madeAt && since === acts.asked.since,
  );
  const asksHere = askedCopy !== undefined && !(isList && hasSidebar);
  useEffect(() => {
    const isTouch = matchMedia("(pointer: coarse)").matches;
    document.documentElement.toggleAttribute("data-keeps-focus", isTouch);
  }, []);

  const railPlace = here === undefined ? null : isReady ? `${here.copy.id}/${key}` : here.copy.id;
  const isListed = useCallback(
    (one: string) => copies.some(({ id }) => id === one.split("/")[0]),
    [copies],
  );
  const panels = useRailPanels(railPlace, isListed);
  const closeDrawer = useCallback(() => {
    setDrawer(null);
  }, []);
  const reads = useRailReads({
    place: isReady ? here : undefined,
    here: isReady ? ref : null,
    isRailShown: railBeside || drawerShown,
    ...{ panels, sessions, isListed, notify, onCentre: closeDrawer },
  });
  useBackCloses(places, drawerShown || sheetShown || asksHere || reads.isOverlaid, () => {
    setDrawer(null);
    setSheet(false);
    acts.ask(null);
    reads.closeOverlays();
  });
  const opensWith = isReady ? reads.opensWith : onlyCloud;
  if (railPlace !== null && !panels.settled && opensWith !== null) panels.settle(opensWith);
  const processes = useProcesses({
    copy: isReady ? copyId : null,
    live: isReady ? liveIn(sessions.all.filter((tab) => tab.workspace.projectId === copyId)) : "",
    finished: sessions.all
      .filter(turnEnded)
      .map((tab) => tab.key)
      .sort()
      .join(" "),
    notify,
  });

  const listed = useMemo(() => copies.map(cloudPlace), [copies]);
  const reasons = useMemo(() => inboxReasons(sessions.agents, []), [sessions.agents]);
  const inbox = inboxRows(
    reasons.filter((reason) => !dismissed.has(dismissKey(reason))),
    ({ projectId, workspace }) =>
      listed.some(
        ({ id, workspaces }) => id === projectId && workspaces.some((one) => one.key === workspace),
      ),
  );
  const dismiss = (gone: readonly InboxReason[]) => {
    const live = new Set(reasons.map(dismissKey));
    setDismissed(
      (current) =>
        new Set([...[...current].filter((one) => live.has(one)), ...gone.map(dismissKey)]),
    );
  };

  const { find } = reads;
  const registry = useMemo(
    () =>
      createCommandRegistry([
        { id: "files.open", title: "Open a file by name", available: isReady, run: find },
        {
          id: "sidebar.toggle",
          title: sidebarShown ? "Hide the sidebar" : "Show the sidebar",
          shortcut: { key: "b" },
          available: hasSidebar,
          run: () => {
            keep({ sidebar: !sidebarShown });
            focusSoon(sidebarShown ? "sidebar-show" : "sidebar-toggle");
          },
        },
        {
          id: "rail.toggle",
          title: railBeside || drawerShown ? "Hide the rail" : "Show the rail",
          shortcut: { key: "e" },
          available: copyId !== null,
          run: () => {
            if (!drawerShown && isPhone && places.isCovered()) return;
            if (isWide) keep({ rail: !railBeside });
            else setDrawer(drawerShown ? null : copyId);
            focusSoon(railBeside || drawerShown ? "rail-show" : "rail-hide");
          },
        },
        {
          ...{ id: "project.add", title: "Add a project", available: true },
          run: () => {
            go({ page: "add" });
          },
        },
        {
          id: "inbox.show",
          title: "Show Inbox",
          available: true,
          run: () => {
            if (isInbox) back();
            else go({ page: "inbox" });
          },
        },
        {
          id: "settings.show",
          title: "Open settings",
          available: true,
          run: () => {
            if (!isSettings) go({ page: "settings" });
          },
        },
      ]),
    [
      sidebarShown,
      hasSidebar,
      railBeside,
      drawerShown,
      copyId,
      isWide,
      isPhone,
      isInbox,
      isSettings,
      places,
      keep,
      go,
      back,
      isReady,
      find,
    ],
  );

  const askAct = (copy: CloudCopyView, { act, asks }: CopyAct, returnFocusTo: string) => {
    if (!asks) {
      acts.ask(null);
      acts.run(copy, act, null);
      return;
    }
    setDrawer(null);
    setSheet(false);
    acts.ask({ id: copy.id, act, madeAt: copy.madeAt, since: copy.since }, returnFocusTo);
  };
  const goHome = () => {
    go({ page: "copies" });
  };
  const start: ReactNode =
    !hasSidebar || sidebarShown ? null : (
      <CommandButton
        command="sidebar.toggle"
        variant="ghost"
        size="small"
        icon="sidebar"
        label="Show the sidebar"
        tooltip="Show the sidebar"
        expanded={false}
        testId="sidebar-show"
        className="flex-none"
      />
    );
  const held = here && holderOf(here.project.workspaces, here.workspace);
  const holder =
    here === undefined || held === undefined
      ? null
      : {
          label: workspaceLabel(here.project, held),
          onGo: () => {
            select({ projectId: here.copy.id, workspace: held.key });
          },
        };
  const work = ref === null ? undefined : sessions.workIn(ref);
  const worksFrom =
    work && here?.project.workspaces.find(({ key: one }) => one === work.tab.workspace.workspace);
  const lead =
    here === undefined || work === undefined || worksFrom === undefined
      ? null
      : {
          ...{ session: work.tab.name, label: workspaceLabel(here.project, worksFrom) },
          ...{ active: work.active, at: work.at, file: work.file },
          onGo: () => {
            select(work.tab.workspace);
            sessions.activate(work.tab.key);
          },
        };
  const rail = here !== undefined && railPlace !== null && (
    <WebRail
      copy={here.copy}
      project={here.project}
      here={isReady ? ref : null}
      place={railPlace}
      holder={holder}
      panels={panels}
      sessions={sessions}
      processes={processes}
      reads={reads.views}
      onAct={(act) => {
        askAct(here.copy, act, isWide ? panelHeaderId("cloud") : "cloud-header");
      }}
      onKeep={() => {
        acts.keep(here.copy);
      }}
      onSettings={() => {
        setDrawer(null);
        go({ page: "copy-settings", copy: here.copy.id });
      }}
      settings={
        here.copy.repository === null &&
        here.copy.state !== "making" &&
        here.copy.state !== "failed" && (
          <CopySettings
            key={here.copy.id}
            copy={here.copy}
            pro={pro}
            onAct={(act) => {
              askAct(here.copy, act, isWide ? panelHeaderId("cloud") : "cloud-header");
            }}
            onAskLink={() => undefined}
            notify={notify}
          />
        )
      }
      onSelect={select}
    />
  );

  return (
    <CommandsProvider registry={registry}>
      {problem?.kind === "login" && <LoginBanner />}
      {problem !== null && <ProblemBanner problem={problem} />}
      <div
        data-testid="columns"
        className="grid min-h-0 flex-1"
        style={{
          gridTemplateColumns: [
            sidebarShown ? `${String(interfaceLimits.sidebar.initial)}px` : "",
            "minmax(0,1fr)",
            railBeside ? `${String(interfaceLimits.rail.initial)}px` : "",
          ].join(" "),
        }}
      >
        {sidebarShown && (
          <section
            id="web-sidebar"
            data-testid="column-sidebar"
            aria-label="Sidebar"
            className="relative flex min-h-0 flex-col bg-win"
          >
            <WebSidebar
              copies={copies}
              selected={ref}
              sessions={sessions}
              inboxCount={inboxCount(inbox, listed)}
              inboxShown={isInbox}
              onSelect={select}
              onHome={goHome}
              onAct={askAct}
            />
          </section>
        )}
        <main
          data-testid="column-centre"
          aria-label="Workspace"
          className={`relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-bg ${hasSidebar ? `my-2 rounded-[10px] border border-line ${sidebarShown ? "" : "ml-2"} ${railBeside ? "" : "mr-2"}` : ""}`}
        >
          {isInbox && (
            <InboxPage
              rows={inbox}
              projects={listed}
              isCloud={() => false}
              tileOf={(id) => id}
              onOpen={(target) => {
                select(target.workspace);
                if (target.kind === "session") sessions.activate(target.tab);
              }}
              onDismiss={dismiss}
              onBack={back}
              frame={webFrame}
              edges={webEdges}
              start={start}
            />
          )}
          {isSettings && (
            <WebSettings
              plan={plan}
              theme={kept.theme}
              onTheme={(theme) => {
                keep({ theme });
                showWebTheme(theme);
              }}
              onBack={back}
              start={start}
            />
          )}
          {tuned !== undefined && (
            <WebCopySettings
              key={tuned.id}
              copy={tuned}
              places={places}
              pro={pro}
              onAct={(act) => {
                askAct(tuned, act, "project-settings-back");
              }}
              onAgents={(id) => {
                select({ projectId: id, workspace: "main" });
              }}
              onBack={back}
              start={start}
              notify={notify}
            />
          )}
          {here !== undefined && ref !== null && (
            <WebCopyPage
              key={here.copy.id}
              newSessionRef={newSessionRef}
              copy={here.copy}
              here={ref}
              isOpened={isReady}
              railHidden={!railBeside}
              start={start}
              bar={
                hasSidebar ? undefined : (
                  <PhoneCopyBar
                    copy={here.copy}
                    project={here.project}
                    workspace={here.workspace}
                    railShown={drawerShown}
                    onBack={back}
                    onMore={() => {
                      setSheet(true);
                    }}
                  />
                )
              }
              places={places}
              held={{ holder, lead, ...reads.centre }}
              sessions={sessions}
              onAct={(act) => {
                askAct(here.copy, act, "cloud-header");
              }}
              onKeep={() => {
                acts.keep(here.copy);
              }}
              notify={notify}
            />
          )}
          {isAdd && (
            <WebAdd
              follower={follower}
              followed={followed}
              places={places}
              start={start}
              notify={notify}
            />
          )}
          {isList && !hasSidebar && (
            <PhoneProjects
              followed={followed}
              inboxCount={inboxCount(inbox, listed)}
              sessions={sessions}
              onSelect={select}
            />
          )}
          {isList && hasSidebar && (
            <>
              {!sidebarShown && (
                <TopRow
                  frame={webFrame}
                  left={0}
                  right={0}
                  pad={[16, 10]}
                  className="h-12 gap-2 border-b border-line"
                >
                  {start}
                  <span className="flex-1" />
                  <CommandButton
                    command="project.add"
                    variant="ghost"
                    icon="plus"
                    label="Add a project"
                    tooltip="Add a project"
                    testId="web-list-add"
                  />
                </TopRow>
              )}
              {copies.length + unnamed.length === 0 ? (
                <NoCopies />
              ) : (
                <WebCopies
                  followed={followed}
                  acts={acts}
                  onOpen={(id) => {
                    select({ projectId: id, workspace: "main" });
                  }}
                />
              )}
            </>
          )}
        </main>
        {railBeside && (
          <section
            data-testid="column-rail"
            aria-label="Views"
            className="relative flex min-h-0 flex-col bg-win"
          >
            {rail}
          </section>
        )}
      </div>
      {drawerShown && (
        <DialogShell
          testId="web-drawer"
          label="Views"
          closable
          returnFocusTo="rail-show"
          onClose={() => {
            setDrawer(null);
          }}
          className="top-0 right-0 bottom-0 left-auto flex w-[min(348px,100%)] translate-x-0 flex-col rounded-none border-y-0 border-r-0 bg-win pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] phone:w-[calc(100%-44px)]"
        >
          {rail}
        </DialogShell>
      )}
      {sheetShown && ref !== null && (
        <PhoneCopySheet
          copy={here.copy}
          name={here.project.name}
          onNewSession={
            isReady
              ? () => {
                  setSheet(false);
                  newSessionRef.current?.();
                }
              : undefined
          }
          onSettings={() => {
            setSheet(false);
            if (here.copy.repository !== null) go({ page: "copy-settings", copy: here.copy.id });
            else setDrawer(here.copy.id);
          }}
          onAct={(act) => {
            setSheet(false);
            askAct(here.copy, act, "phone-more");
          }}
          onClose={() => {
            setSheet(false);
          }}
        />
      )}
      {asksHere && acts.asked !== null && (
        <CloudActDialog
          copy={askedCopy}
          act={acts.asked.act}
          pro={pro}
          computer="your computer"
          returnFocusTo={acts.askedFrom}
          onClose={() => {
            acts.ask(null);
          }}
          onConfirm={(size) => {
            const { asked } = acts;
            acts.ask(null);
            if (asked !== null) acts.run(askedCopy, asked.act, size);
          }}
        />
      )}
      {reads.standing}
    </CommandsProvider>
  );
}

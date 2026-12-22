import { type Dispatch, type SetStateAction, useMemo } from "react";
import type { InterfaceState, ThemeChoice } from "../../../shared/bridge-contract.ts";
import { profileLimits } from "../../../shared/profiles.ts";
import { curatedThemes } from "../../../shared/themes/curated-themes.ts";
import { invoke } from "../../bridge/bridge-client.ts";
import type { PaletteMode } from "../../palette/palette.tsx";
import type { Profiles } from "../../profiles/use-profiles.tsx";
import type { Notify } from "../../ui/toast.tsx";
import type { releasePage } from "../../updates/what-changed.ts";
import type { UpdateInterface } from "../interface-state.ts";
import type { Shown } from "../shown.ts";
import type { CommandSpec } from "./guarded.ts";

const notificationsOff = "Notifications are off. The sidebar still shows what needs you.";
const notificationsOn = "Notifications are on for every workspace that needs you.";
const answerCardsOff = "Answer cards are off. Inbox still shows what needs you.";
const answerCardsOn =
  "Answer cards are on. An agent you can't see shows at the bottom right when it needs you.";

interface SettingsCommandsInput {
  notifications: InterfaceState["notifications"];
  answerCards: InterfaceState["answerCards"];
  update: UpdateInterface;
  setPage: Dispatch<SetStateAction<Shown | null>>;
  profiles: Profiles;
  openProfile: (id: string | null) => void;
  setChecking: (on: boolean) => void;
  updateReady: string | null;
  release: ReturnType<typeof releasePage>;
  askAboutLink: (address: string, description: string) => void;
  guideListed: boolean;
  showSidebar: () => void;
  showGuide: () => void;
  setPalette: Dispatch<SetStateAction<PaletteMode | null>>;
  notify: Notify;
}

export function useSettingsCommands({
  notifications,
  answerCards,
  update,
  setPage,
  profiles,
  openProfile,
  setChecking,
  updateReady,
  release,
  askAboutLink,
  guideListed,
  showSidebar,
  showGuide,
  setPalette,
  notify,
}: SettingsCommandsInput): readonly CommandSpec[] {
  return useMemo(() => {
    const theme = (choice: ThemeChoice) => () => {
      update((current) => ({ ...current, theme: choice }), true);
    };
    const turnNotifications = (on: boolean) => () => {
      update((current) => ({ ...current, notifications: on }), true);
      notify(on ? notificationsOn : notificationsOff, "info");
    };
    const turnAnswerCards = (on: boolean) => () => {
      update((current) => ({ ...current, answerCards: on }), true);
      notify(on ? answerCardsOn : answerCardsOff, "info");
    };
    return [
      {
        id: "settings.show",
        title: "Open settings",
        shortcut: { key: ",", ctrlAlone: true },
        available: true,
        run: () => {
          setPalette(null);
          setPage((shown) => (shown?.kind === "settings" ? null : { kind: "settings" }));
        },
      },
      {
        id: "profiles.new",
        title: "New profile",
        available: profiles.loaded && profiles.profiles.length < profileLimits.profiles,
        run: () => {
          setPalette(null);
          openProfile(null);
        },
      },
      {
        id: "tools.check",
        title: "Check git, gh and Claude Code",
        available: true,
        run: () => {
          setChecking(true);
        },
      },
      {
        id: "updates.restart",
        title: "Restart to update",
        available: updateReady !== null,
        run: async () => {
          const answer = await invoke("updates.restart", {});
          if (!answer.ok) notify(answer.error.message, "error");
        },
      },
      {
        id: "updates.changes",
        title: `See what changed in Satellite ${satelliteVersion}`,
        available: release !== null,
        run: () => {
          setPalette(null);
          if (release !== null) askAboutLink(release.address, release.description);
        },
      },
      {
        id: "guide.show",
        title: "Show the guide",
        available: guideListed,
        run: () => {
          showSidebar();
          showGuide();
        },
      },
      {
        id: "theme.system",
        title: "Follow the system theme",
        available: true,
        run: theme("system"),
      },
      { id: "theme.light", title: "Use the light theme", available: true, run: theme("light") },
      { id: "theme.dark", title: "Use the dark theme", available: true, run: theme("dark") },
      ...curatedThemes.map(({ id, name }) => ({
        id: `theme.${id}` as const,
        title: `Use the ${name} theme`,
        available: true,
        run: theme(id),
      })),
      {
        id: "notifications.off",
        title: "Turn notifications off",
        available: notifications,
        run: turnNotifications(false),
      },
      {
        id: "notifications.on",
        title: "Turn notifications on",
        available: !notifications,
        run: turnNotifications(true),
      },
      {
        id: "answer-cards.off",
        title: "Turn answer cards off",
        available: answerCards,
        run: turnAnswerCards(false),
      },
      {
        id: "answer-cards.on",
        title: "Turn answer cards on",
        available: !answerCards,
        run: turnAnswerCards(true),
      },
    ];
  }, [
    notifications,
    answerCards,
    update,
    setPage,
    profiles,
    openProfile,
    setChecking,
    updateReady,
    release,
    askAboutLink,
    guideListed,
    showSidebar,
    showGuide,
    setPalette,
    notify,
  ]);
}

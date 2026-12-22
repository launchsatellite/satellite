import { useLayoutEffect, useRef, useState, type ReactNode, type UIEvent } from "react";
import type { CustomAgent, ThemeChoice, UpdateState } from "../../shared/bridge-contract.ts";
import { curatedTheme } from "../../shared/themes/curated-themes.ts";
import { CustomAgents } from "../agents/custom-agents.tsx";
import { CloudSection } from "../cloud/cloud-section.tsx";
import { useCloud } from "../cloud/use-cloud.ts";
import { ExtensionsSection } from "./extensions-section.tsx";
import { commandShortcut, useCommands } from "../commands/commands-context.tsx";
import { NewProfileButton, ProfilesSection } from "../profiles/profiles-section.tsx";
import { ThemeSelect } from "./theme-select.tsx";
import { ToolChecks } from "../setup/tool-check.tsx";
import { Button } from "../ui/button.tsx";
import { Icon, type IconName } from "../ui/icon.tsx";
import { KeyHint } from "../ui/key-hint.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { rowLook, rowRing } from "../ui/row-look.ts";
import type { Notify } from "../ui/toast.tsx";
import { UpdatesSection } from "../updates/updates-section.tsx";
import { releasePage, seeWhatChanged } from "../updates/what-changed.ts";
import { usePageEscape, useReturnFocus } from "../window/page.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";

interface SettingsPageProps {
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
  notifications: boolean;
  onNotifications: (on: boolean) => void;
  answerCards: boolean;
  onAnswerCards: (on: boolean) => void;
  updates: UpdateState;
  updateChecks: boolean;
  onUpdateChecks: (on: boolean) => void;
  agents: readonly CustomAgent[];
  onAgents: (agents: readonly CustomAgent[]) => void;
  guideReady: boolean;
  onShowGuide: () => void;
  onLink: (address: string, description: string) => void;
  projectCount: number;
  onNewProfile: () => void;
  onEditProfile: (id: string) => void;
  onAskLink: (address: string) => void;
  notify: Notify;
  section?: string;
  onClose: () => void;
  frame: Frame;
  sidebar: number;
  fallback: string;
}

const release = releasePage(satelliteVersion);
const repositoryAddress = "https://github.com/launchsatellite/satellite";
const securityAddress = `${repositoryAddress}/security/policy`;
const repositorySentence = "Satellite's source on GitHub, where its issues and releases live too.";
const securitySentence = "How to report a vulnerability in Satellite privately, never in public.";
const switches = [
  { value: "on", label: "On", testId: "settings-notifications-on" },
  { value: "off", label: "Off", testId: "settings-notifications-off" },
] as const;
const cardSwitches = [
  { value: "on", label: "On", testId: "settings-answer-cards-on" },
  { value: "off", label: "Off", testId: "settings-answer-cards-off" },
] as const;
const note = "text-[12px] text-dim";
const readingLine = 48;
const sections: readonly [
  { testId: string; name: string; icon?: IconName },
  ...{ testId: string; name: string; icon?: IconName }[],
] = [
  { testId: "settings-appearance", name: "Appearance", icon: "settings" },
  { testId: "settings-notifications", name: "Notifications", icon: "bell" },
  { testId: "settings-agents", name: "Agents", icon: "agents" },
  { testId: "settings-cloud", name: "Cloud", icon: "cloud" },
  { testId: "settings-extensions", name: "Extensions", icon: "extension" },
  { testId: "settings-profiles", name: "Profiles", icon: "profile" },
  { testId: "settings-tools", name: "Tools", icon: "check" },
  { testId: "settings-guide", name: "Guide", icon: "chevron-right" },
  { testId: "settings-shortcuts", name: "Keyboard shortcuts", icon: "keys" },
  { testId: "settings-updates", name: "Updates", icon: "update" },
  { testId: "settings-about", name: "About Satellite" },
];

function Section({
  title,
  testId,
  action,
  bare = false,
  children,
}: {
  title: string;
  testId: string;
  action?: ReactNode;
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={testId}
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
      className="flex scroll-mt-6 flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-4">
        <h3
          id={`${testId}-title`}
          tabIndex={-1}
          className="font-display text-[15px] leading-5 font-bold tracking-[-0.02em] outline-none"
        >
          {title}
        </h3>
        {action}
      </div>
      {bare ? (
        children
      ) : (
        <div className="flex flex-col gap-3 rounded-[10px] border border-line bg-raised p-4">
          {children}
        </div>
      )}
    </section>
  );
}

function Setting({
  name,
  detail,
  children,
}: {
  name: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-[180px] flex-1 flex-col gap-1">
        <p className="text-[13px] text-fg">{name}</p>
        <p className={note}>{detail}</p>
      </div>
      {children}
    </div>
  );
}

function ShortcutList() {
  const { commands } = useCommands();
  return (
    <ul className="flex flex-col">
      {commands.flatMap((command) => {
        const keys = commandShortcut(command);
        if (keys === undefined) return [];
        return [
          <li
            key={command.id}
            data-testid={`settings-shortcut-${command.id.replaceAll(".", "-")}`}
            className="flex h-7 items-center justify-between gap-4 text-[13px] text-fg2"
          >
            <span className="truncate">{command.title}</span>
            <KeyHint keys={keys} />
          </li>,
        ];
      })}
    </ul>
  );
}

export function SettingsPage({
  theme,
  onTheme,
  notifications,
  onNotifications,
  answerCards,
  onAnswerCards,
  updates,
  updateChecks,
  onUpdateChecks,
  agents,
  onAgents,
  guideReady,
  onShowGuide,
  onLink,
  projectCount,
  onNewProfile,
  onEditProfile,
  onAskLink,
  notify,
  section,
  onClose,
  frame,
  sidebar,
  fallback,
}: SettingsPageProps) {
  const credited = curatedTheme(theme);
  const cloud = useCloud() ?? null;
  const shownSections = sections.filter(
    ({ testId }) => testId !== "settings-cloud" || cloud !== null,
  );
  const [current, setCurrent] = useState<string>(section ?? sections[0].testId);
  const [opening] = useState(section);
  const reached = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const jumped = useRef(false);
  const back = useRef<HTMLDivElement>(null);
  const hasCloud = cloud !== null;
  const jumpTo = (target: HTMLElement) => {
    const before = scroller.current?.scrollTop;
    target.scrollIntoView({ block: "start" });
    jumped.current = scroller.current?.scrollTop !== before;
  };
  usePageEscape(onClose);
  useReturnFocus(back, "button", fallback);
  useLayoutEffect(() => {
    if (opening === undefined || reached.current) return;
    const target = document.getElementById(opening);
    if (target === null) return;
    reached.current = true;
    jumpTo(target);
  }, [opening, hasCloud]);
  const follow = ({ currentTarget: page }: UIEvent<HTMLDivElement>) => {
    if (jumped.current) {
      jumped.current = false;
      return;
    }
    const line = page.getBoundingClientRect().top + readingLine;
    const atEnd = page.scrollTop + page.clientHeight >= page.scrollHeight - 1;
    const reading = shownSections.findLast(({ testId }) => {
      const top = document.getElementById(testId)?.getBoundingClientRect().top;
      return atEnd || (top !== undefined && top <= line);
    });
    setCurrent((reading ?? sections[0]).testId);
  };
  return (
    <div
      data-testid="settings-page"
      className="absolute inset-0 z-40 grid bg-win text-fg"
      style={{ gridTemplateColumns: `${String(sidebar)}px minmax(0,1fr)` }}
    >
      <nav aria-label="Settings" className="flex min-h-0 flex-col gap-[2px] px-2 pb-3">
        <TopRow frame={frame} left={0} right={sidebar} className="-mx-2 h-11" />
        <div ref={back}>
          <Button
            variant="ghost"
            icon="arrow-left"
            tooltip="Back to work"
            shortcut="Esc"
            onClick={onClose}
            testId="settings-back"
            className="w-full justify-start"
          >
            Back to work
          </Button>
        </div>
        <p className="px-2 pt-4 pb-1 text-[11px] font-semibold text-dim">Settings</p>
        {shownSections.map((section) => [
          section.icon === undefined && <span key="fill" className="flex-1" />,
          <button
            key={section.testId}
            type="button"
            aria-current={current === section.testId}
            data-testid={`${section.testId}-link`}
            onClick={() => {
              setCurrent(section.testId);
              const shown = document.getElementById(section.testId);
              if (shown !== null) jumpTo(shown);
              document.getElementById(`${section.testId}-title`)?.focus();
            }}
            className={`flex h-8 items-center gap-2 px-2 text-left text-[13px] font-medium text-fg ${rowLook(current === section.testId)} ${rowRing}`}
          >
            {section.icon === undefined ? (
              <span className="flex flex-1 justify-between text-[12px] text-dim">
                {section.name}
                <span className="font-pixel uppercase">{satelliteVersion}</span>
              </span>
            ) : (
              <>
                <Icon name={section.icon} />
                {section.name}
              </>
            )}
          </button>,
        ])}
      </nav>
      <main
        aria-label="Settings"
        className="my-2 mr-2 flex min-h-0 flex-col overflow-hidden rounded-[10px] border border-line bg-bg"
      >
        <TopRow frame={frame} left={sidebar} right={0} className="h-12" />
        <div ref={scroller} onScroll={follow} className="relative min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[640px] flex-col gap-8 px-8 pb-12">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-[22px] leading-7 font-bold tracking-[-0.02em]">
                Settings
              </h2>
              <p className="text-[13px] text-fg2">Every choice applies at once.</p>
            </div>
            <Section title="Appearance" testId="settings-appearance">
              <Setting
                name="Theme"
                detail="The terminal, the code and the window follow it at once."
              >
                <ThemeSelect theme={theme} onTheme={onTheme} />
              </Setting>
              {credited !== undefined && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <p data-testid="settings-theme-credit" className={`min-w-[180px] flex-1 ${note}`}>
                    {credited.credit}
                  </p>
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => {
                      onLink(credited.site, `The home of the ${credited.name} theme.`);
                    }}
                    testId="settings-theme-site"
                  >
                    Open the theme&apos;s site
                  </Button>
                </div>
              )}
            </Section>
            <Section title="Notifications" testId="settings-notifications">
              <Setting
                name="System notifications"
                detail="Only when a workspace needs you and the window is out of sight. Inbox fills either way, and your system's settings for Satellite still decide whether they show."
              >
                <Segmented
                  label="System notifications"
                  value={notifications ? "on" : "off"}
                  options={switches}
                  onChange={(value) => {
                    onNotifications(value === "on");
                  }}
                />
              </Setting>
              <Setting
                name="Answer cards"
                detail="A card at the bottom right when an agent you can't see needs you, so you answer it in its own terminal without leaving what you're reading. Inbox fills either way."
              >
                <Segmented
                  label="Answer cards"
                  value={answerCards ? "on" : "off"}
                  options={cardSwitches}
                  onChange={(value) => {
                    onAnswerCards(value === "on");
                  }}
                />
              </Setting>
            </Section>
            <Section title="Agents" testId="settings-agents">
              <CustomAgents agents={agents} onAgents={onAgents} />
            </Section>
            {cloud !== null && (
              <Section title="Cloud" testId="settings-cloud" bare>
                <CloudSection view={cloud} notify={notify} onAskLink={onAskLink} onLink={onLink} />
              </Section>
            )}
            <Section title="Extensions" testId="settings-extensions">
              <ExtensionsSection />
            </Section>
            <Section
              title="Profiles"
              testId="settings-profiles"
              action={<NewProfileButton onNew={onNewProfile} />}
              bare
            >
              <ProfilesSection
                projectCount={projectCount}
                onEdit={onEditProfile}
                onAskLink={onAskLink}
                notify={notify}
              />
            </Section>
            <Section title="Tools" testId="settings-tools">
              <p className={note}>
                Satellite runs your own git, gh and Claude Code, and Codex or Grok Build if you
                start them.
              </p>
              <ToolChecks testPrefix="settings-check" />
            </Section>
            <Section title="Guide" testId="settings-guide">
              <Setting
                name="The guide"
                detail={
                  guideReady
                    ? "Four cards beside the controls nobody guesses, from the first step that still applies."
                    : "It starts once you add a project."
                }
              >
                <Button
                  variant="secondary"
                  size="small"
                  onClick={onShowGuide}
                  disabled={!guideReady}
                  testId="settings-show-guide"
                >
                  Show the guide
                </Button>
              </Setting>
            </Section>
            <Section title="Keyboard shortcuts" testId="settings-shortcuts">
              <ShortcutList />
            </Section>
            <Section title="Updates" testId="settings-updates">
              <UpdatesSection
                state={updates}
                checks={updateChecks}
                onChecks={onUpdateChecks}
                onLink={onLink}
                notify={notify}
              />
            </Section>
            <Section title="About" testId="settings-about">
              <div className="flex flex-col gap-1">
                <p data-testid="settings-version" className="text-[13px] text-fg">
                  {`Satellite ${satelliteVersion}`}
                </p>
                <p className={note}>
                  Open source under the MIT licence. The licences of the parts inside ship beside it
                  in third-party-licenses.md.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {release !== null && (
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => {
                      onLink(release.address, release.description);
                    }}
                    testId="settings-changes"
                  >
                    {seeWhatChanged}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => {
                    onLink(repositoryAddress, repositorySentence);
                  }}
                  testId="settings-repository"
                >
                  Open the repository
                </Button>
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => {
                    onLink(securityAddress, securitySentence);
                  }}
                  testId="settings-security"
                >
                  Read the security policy
                </Button>
              </div>
            </Section>
          </div>
        </div>
      </main>
    </div>
  );
}

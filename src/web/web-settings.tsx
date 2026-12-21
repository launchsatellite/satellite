import { useState, type ComponentProps, type ReactNode } from "react";
import { CloudCard, Row } from "../renderer/cloud/cloud-card.tsx";
import { planLimits, planNames } from "../renderer/cloud/cloud-words.ts";
import { CopySettingsPage } from "../renderer/cloud/copy-settings.tsx";
import { LinkDialog } from "../renderer/sessions/link-dialog.tsx";
import { ThemeSelect } from "../renderer/settings/theme-select.tsx";
import { Page } from "../renderer/window/page.tsx";
import type { ThemeChoice } from "../shared/bridge-contract.ts";
import { curatedTheme } from "../shared/themes/curated-themes.ts";
import type { Followed } from "./copy-follower.ts";
import { useBackCloses } from "./use-back-closes.ts";
import { copyCodeWith } from "./web-copy-steps.tsx";
import { webEdges, webFrame } from "./web-frame.ts";
import type { WebPlaces } from "./web-places.ts";

function planWords(plan: Followed["plan"]): string {
  if (plan === undefined) return "Reading your plan";
  if (plan !== null) return `${planNames[plan]}. ${planLimits[plan]}`;
  return "The web app doesn't know your plan, so the limits of Hobby apply here.";
}

export function WebSettings({
  plan,
  theme,
  onTheme,
  onBack,
  start,
}: {
  plan: Followed["plan"];
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
  onBack: () => void;
  start: ReactNode;
}) {
  return (
    <Page
      here="Settings"
      title="Settings"
      lead="The theme applies at once, in this browser only."
      testId="web-settings"
      returnTo="sidebar-settings"
      focusFirst="[data-testid='web-settings-back']"
      onBack={onBack}
      start={start}
      frame={webFrame}
      edges={webEdges}
    >
      <CloudCard name="Appearance" testId="web-appearance">
        <Row
          name="Theme"
          detail={curatedTheme(theme)?.credit ?? "The page and the terminal follow it."}
        >
          <ThemeSelect theme={theme} onTheme={onTheme} />
        </Row>
      </CloudCard>
      <CloudCard name="Vercel" testId="web-vercel">
        <Row testId="web-plan" name="satellite-cloud" detail={planWords(plan)} />
      </CloudCard>
      <CloudCard name="App" testId="web-app">
        <Row
          testId="web-version"
          name={`Satellite ${satelliteVersion}`}
          detail="Updated from your computer, in Settings, Cloud."
        />
      </CloudCard>
    </Page>
  );
}

export function WebCopySettings({
  places,
  ...props
}: Omit<ComponentProps<typeof CopySettingsPage>, "onAskLink" | "onCopyCode" | "frame" | "edges"> & {
  places: WebPlaces;
}) {
  const [link, setLink] = useState<string | null>(null);
  useBackCloses(places, link !== null, () => {
    setLink(null);
  });
  return (
    <>
      <CopySettingsPage
        {...props}
        onAskLink={setLink}
        onCopyCode={copyCodeWith(props.notify)}
        frame={webFrame}
        edges={webEdges}
      />
      {link !== null && (
        <LinkDialog
          key={link}
          address={link}
          description="The text in the terminal points to this address. Check it before you open it."
          onClose={() => {
            setLink(null);
          }}
          notify={props.notify}
        />
      )}
    </>
  );
}

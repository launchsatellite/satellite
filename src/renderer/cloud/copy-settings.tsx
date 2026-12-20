import type { ComponentProps } from "react";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Page } from "../window/page.tsx";
import { cloudPlace } from "./cloud-places.ts";
import { CloudSettings } from "./cloud-settings.tsx";

type CopySettingsProps = Omit<
  ComponentProps<typeof CloudSettings>,
  "onTune" | "onSetup" | "onVariables"
>;

export function CopySettings(props: CopySettingsProps) {
  const copy = props.copy.id;
  return (
    <CloudSettings
      {...props}
      onTune={(tuning) => invoke("cloud.tune", { copy, ...tuning })}
      onSetup={(setup) => invoke("cloud.setup", { copy, setup })}
      onVariables={(variables) => invoke("cloud.variables", { copy, variables })}
    />
  );
}

export function CopySettingsPage({
  onAgents,
  onBack,
  start,
  frame,
  edges,
  ...settings
}: CopySettingsProps &
  Pick<ComponentProps<typeof Page>, "onBack" | "start" | "frame" | "edges"> & {
    onAgents: (copyId: string) => void;
  }) {
  const { id, name } = cloudPlace(settings.copy);
  return (
    <Page
      parent={{
        name,
        onOpen: () => {
          onAgents(id);
        },
      }}
      here="Project settings"
      title={visibleText(name)}
      lead="How this project runs in the cloud."
      testId="project-settings"
      returnTo="cloud-header"
      focusFirst="[data-testid='project-settings-back']"
      onBack={onBack}
      start={start}
      frame={frame}
      edges={edges}
    >
      <CopySettings {...settings} />
    </Page>
  );
}

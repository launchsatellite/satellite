import type { ComponentProps } from "react";
import { stampOf } from "../../shared/cloud-choices.ts";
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
  const { id: copy, network, setup, variables } = props.copy;
  return (
    <CloudSettings
      {...props}
      onTune={(tuning) =>
        invoke("cloud.tune", {
          copy,
          ...tuning,
          ...(tuning.network === undefined ? {} : { seenNetwork: network }),
        })
      }
      onSetup={(command) =>
        invoke("cloud.setup", { copy, setup: command, seenSetup: setup?.command ?? "" })
      }
      onVariables={async (next) =>
        invoke("cloud.variables", {
          copy,
          variables: next,
          seenVariables: await stampOf(variables ?? []),
        })
      }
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

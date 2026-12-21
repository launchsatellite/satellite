import type { ComponentProps } from "react";
import type { BridgeResult, CloudCopyView } from "../../shared/bridge-contract.ts";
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

function refusedNow(): Promise<BridgeResult<never>> {
  const error = { code: "refused", message: "That copy isn't on. Wake it first." } as const;
  return Promise.resolve({ ok: false, error });
}

export function CopySettings(props: CopySettingsProps) {
  const copy = props.copy.id;
  const run = ({ madeAt, since }: CloudCopyView) =>
    madeAt === null ? {} : { run: { madeAt, since } };
  return (
    <CloudSettings
      {...props}
      onTune={(tuning, from) =>
        invoke("cloud.tune", {
          copy,
          ...tuning,
          ...(tuning.network === undefined ? {} : { seenNetwork: from.network }),
          ...run(from),
        })
      }
      onSetup={(command, { madeAt, since, setup }) =>
        madeAt === null
          ? refusedNow()
          : invoke("cloud.setup", {
              copy,
              setup: command,
              seenSetup: setup?.command ?? "",
              run: { madeAt, since },
            })
      }
      onVariables={async (next, { madeAt, since, variables }) =>
        madeAt === null
          ? refusedNow()
          : invoke("cloud.variables", {
              copy,
              variables: next,
              seenVariables: await stampOf(variables ?? []),
              run: { madeAt, since },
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

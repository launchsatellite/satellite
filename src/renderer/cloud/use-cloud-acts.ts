import { useState } from "react";
import type {
  CloudAct,
  CloudCopyView,
  CloudSize,
  ProjectView,
} from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import type { Notify } from "../ui/toast.tsx";
import { cloudPlace } from "./cloud-places.ts";
import type { CopyAct } from "./cloud-words.ts";
import type { CloudPlaces } from "./use-cloud-places.ts";

interface AskedAct {
  id: string;
  act: CloudAct;
  madeAt: number | null;
  since: number;
  returnFocusTo: string;
}
interface CloudActsInput {
  places: Pick<CloudPlaces, "copies" | "signedOut" | "learn">;
  clone: (repository: string) => Promise<{ project: ProjectView; folder: string } | undefined>;
  onCloned: (projectId: string) => void;
  notify: Notify;
}
interface CloudActs {
  cloning: { id: string; name: string } | null;
  cloneCopy: (copy: CloudCopyView) => void;
  cancelClone: () => void;
  askedAct: AskedAct | null;
  askedCopy: CloudCopyView | undefined;
  closeAskedAct: () => void;
  actOn: (copy: CloudCopyView, act: CloudAct, size?: CloudSize | null) => void;
  keepCopy: (copy: CloudCopyView) => void;
  askAct: (copy: CloudCopyView, asked: CopyAct, returnFocusTo: string) => void;
}

export function useCloudActs({
  places: { copies, signedOut, learn },
  clone,
  onCloned,
  notify,
}: CloudActsInput): CloudActs {
  const [cloning, setCloning] = useState<{ id: string; name: string } | null>(null);
  const cloneCopy = (copy: CloudCopyView) => {
    const { repository } = copy;
    if (repository === null) return;
    setCloning({ id: copy.id, name: cloudPlace(copy).name });
    void clone(repository).then((cloned) => {
      setCloning(null);
      if (cloned === undefined) return;
      const { project, folder } = cloned;
      learn(project.id, repository);
      onCloned(project.id);
      notify(`Cloned ${project.name} into ${folder}.`, "info");
    });
  };
  const cancelClone = () => {
    void invoke("cloud.clone-cancel", {}).then((answer) => {
      if (!answer.ok) notify(answer.error.message, "error");
    });
  };
  const [askedAct, setAskedAct] = useState<AskedAct | null>(null);
  const foundCopy = askedAct === null || signedOut ? undefined : copies.get(askedAct.id);
  const isAsked = foundCopy?.madeAt === askedAct?.madeAt && foundCopy?.since === askedAct?.since;
  const askedCopy = isAsked ? foundCopy : undefined;
  if (askedAct !== null && askedCopy === undefined) setAskedAct(null);
  const actOn = (copy: CloudCopyView, act: CloudAct, size: CloudSize | null = null) => {
    setAskedAct(null);
    const { id, unpushed, madeAt, since } = copy;
    if (madeAt === null) return;
    void invoke("cloud.act", { copy: id, act, unpushed, size, madeAt, since }).then((answer) => {
      if (!answer.ok) notify(answer.error.message, "error");
    });
  };
  const keepCopy = ({ id, madeAt, since }: CloudCopyView) => {
    if (madeAt === null) return;
    void invoke("cloud.tune", { copy: id, keep: true, run: { madeAt, since } }).then((answer) => {
      if (!answer.ok) notify(answer.error.message, "error");
    });
  };
  const askAct = (copy: CloudCopyView, { act, asks }: CopyAct, returnFocusTo: string) => {
    if (asks) {
      setAskedAct({ id: copy.id, act, madeAt: copy.madeAt, since: copy.since, returnFocusTo });
    } else actOn(copy, act);
  };
  const closeAskedAct = () => {
    setAskedAct(null);
  };
  return {
    cloning,
    cloneCopy,
    cancelClone,
    askedAct,
    askedCopy,
    closeAskedAct,
    actOn,
    keepCopy,
    askAct,
  };
}

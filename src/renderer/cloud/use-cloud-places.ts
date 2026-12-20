import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CloudCopyView, CloudView, ProjectView } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import {
  aloneInOrder,
  cloudPlace,
  copiesOfProjects,
  isSignedOut,
  lastSeen,
} from "./cloud-places.ts";

export interface CloudPlaces {
  copies: ReadonlyMap<string, CloudCopyView>;
  places: readonly ProjectView[];
  copyOf: ReadonlyMap<string, CloudCopyView>;
  alone: ReadonlyMap<string, CloudCopyView>;
  signedOut: boolean;
  learn: (projectId: string, repository: string) => void;
  projectOf: (copyId: string) => string | undefined;
}

const noCopies: readonly CloudCopyView[] = [];

export function useCloudPlaces(
  cloud: CloudView | null,
  projects: readonly ProjectView[] | undefined,
): CloudPlaces {
  const [repositories, setRepositories] = useState<ReadonlyMap<string, string>>();
  const asked = useRef<{ readonly wanted: string }>(undefined);
  const [seen, setSeen] = useState(noCopies);
  const signedOut = isSignedOut(cloud);
  if (cloud?.account.state === "connected" && cloud.copies.read && cloud.copies.list !== seen) {
    setSeen(cloud.copies.list);
  }
  const frozen = useMemo(() => seen.map(lastSeen), [seen]);
  const list = signedOut ? frozen : cloud?.copies.list;
  const wanted =
    list === undefined || list.length === 0
      ? ""
      : `${(projects ?? []).map(({ id }) => id).join(" ")}|${list.map(({ id }) => id).join(" ")}`;
  useEffect(() => {
    if (projects === undefined || wanted === "" || asked.current?.wanted === wanted) return;
    const mine = { wanted };
    asked.current = mine;
    const ids = wanted.split("|")[0]?.split(" ").filter(Boolean) ?? [];
    void Promise.all(
      ids.map(async (projectId) => {
        const answer = await invoke("cloud.repository", { projectId });
        return [projectId, answer.ok ? answer.value.repository : undefined] as const;
      }),
    ).then((found) => {
      if (asked.current !== mine) return;
      if (found.some(([, remote]) => remote === undefined)) asked.current = undefined;
      setRepositories(
        (known) =>
          new Map(
            found.flatMap(([id, remote]) => {
              const repository = remote === undefined ? known?.get(id) : remote;
              return repository == null ? [] : [[id, repository]];
            }),
          ),
      );
    });
  }, [projects, wanted, list]);
  const learn = useCallback((projectId: string, repository: string) => {
    setRepositories((known) => new Map(known).set(projectId, repository));
  }, []);
  return useMemo(() => {
    const copies = list ?? [];
    const { paired, alone } = copiesOfProjects(copies, repositories ?? new Map());
    const unpaired = repositories === undefined ? [] : aloneInOrder(alone);
    const owners = new Map([...paired].map(([projectId, { id }]) => [id, projectId]));
    return {
      copies: new Map(copies.map((copy) => [copy.id, copy])),
      places: copies.map(cloudPlace),
      copyOf: paired,
      alone: new Map(unpaired.map((copy) => [copy.id, copy])),
      signedOut,
      learn,
      projectOf: (copyId) => owners.get(copyId),
    };
  }, [list, repositories, signedOut, learn]);
}

import { useEffect, useMemo, useRef, useState } from "react";
import type { CloudCopyView, CloudView, ProjectView } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { cloudPlace, copiesOfProjects } from "./cloud-places.ts";

export interface CloudPlaces {
  copies: ReadonlyMap<string, CloudCopyView>;
  places: readonly ProjectView[];
  copyOf: ReadonlyMap<string, CloudCopyView>;
  projectOf: (copyId: string) => string | undefined;
}

export function useCloudPlaces(
  cloud: CloudView | null,
  projects: readonly ProjectView[] | undefined,
): CloudPlaces {
  const [repositories, setRepositories] = useState<ReadonlyMap<string, string>>(new Map());
  const asked = useRef<{ readonly wanted: string }>(undefined);
  const list = cloud?.copies.list;
  const wanted =
    list === undefined || list.length === 0
      ? ""
      : `${(projects ?? []).map(({ id }) => id).join(" ")}|${list.map(({ id }) => id).join(" ")}`;
  useEffect(() => {
    if (wanted === "" || asked.current?.wanted === wanted) return;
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
              const repository = remote === undefined ? known.get(id) : remote;
              return repository == null ? [] : [[id, repository]];
            }),
          ),
      );
    });
  }, [wanted, list]);
  return useMemo(() => {
    const copies = list ?? [];
    const { paired } = copiesOfProjects(copies, repositories);
    const owners = new Map([...paired].map(([projectId, { id }]) => [id, projectId]));
    return {
      copies: new Map(copies.map((copy) => [copy.id, copy])),
      places: copies.map(cloudPlace),
      copyOf: paired,
      projectOf: (copyId) => owners.get(copyId),
    };
  }, [list, repositories]);
}

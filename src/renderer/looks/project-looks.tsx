import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ProjectLook, ProjectView } from "../../shared/bridge-contract.ts";
import { defaultHue, type ProjectHue } from "../../shared/project-glyph.ts";
import { invoke } from "../bridge/bridge-client.ts";
import type { Notify } from "../ui/toast.tsx";

export interface ProjectFace {
  name: string;
  hue: ProjectHue;
  seed: number;
  image: string | null;
}
interface Looks {
  faceOf: (projectId: string) => ProjectFace | undefined;
  save: (projectId: string, hue: ProjectHue, seed: number) => void;
  chooseImage: (projectId: string) => Promise<void>;
  clearImage: (projectId: string) => void;
}
interface LooksProviderProps {
  projects: readonly ProjectView[] | undefined;
  notify: Notify;
  children: ReactNode;
}

const listFailure = "Satellite couldn't read the project icons, so each shows its glyph for now.";

const LooksContext = createContext<Looks>({
  faceOf: () => undefined,
  save: () => undefined,
  chooseImage: () => Promise.resolve(),
  clearImage: () => undefined,
});

export function defaultFace(name: string): ProjectFace {
  return { name, hue: defaultHue(name), seed: 0, image: null };
}

export function LooksProvider({ projects, notify, children }: LooksProviderProps) {
  const [looks, setLooks] = useState<ReadonlyMap<string, ProjectLook>>(new Map());
  const ids = (projects ?? []).map(({ id }) => id).join(" ");
  useEffect(() => {
    if (ids === "") return;
    void invoke("looks.list", {}).then((result) => {
      if (!result.ok) {
        notify(listFailure, "notice");
        return;
      }
      setLooks(new Map(result.value.looks.map((look) => [look.projectId, look])));
    });
  }, [ids, notify]);
  const keep = useCallback((look: ProjectLook) => {
    setLooks((current) => new Map(current).set(look.projectId, look));
  }, []);
  const value = useMemo<Looks>(
    () => ({
      faceOf: (projectId) => {
        const project = projects?.find(({ id }) => id === projectId);
        if (project === undefined) return undefined;
        const look = looks.get(projectId);
        return look === undefined ? defaultFace(project.name) : { ...look, name: project.name };
      },
      save: (projectId, hue, seed) => {
        const before = looks.get(projectId);
        keep({ projectId, hue, seed, image: before?.image ?? null });
        void invoke("looks.save", { projectId, hue, seed }).then((result) => {
          if (result.ok) {
            keep(result.value.look);
            return;
          }
          notify(result.error.message, "error");
          setLooks((current) => {
            const next = new Map(current);
            if (before === undefined) next.delete(projectId);
            else next.set(projectId, before);
            return next;
          });
        });
      },
      chooseImage: async (projectId) => {
        const result = await invoke("looks.choose-image", { projectId });
        if (!result.ok) notify(result.error.message, "error");
        else if (result.value.outcome === "chosen") keep(result.value.look);
      },
      clearImage: (projectId) => {
        void invoke("looks.clear-image", { projectId }).then((result) => {
          if (result.ok) keep(result.value.look);
          else notify(result.error.message, "error");
        });
      },
    }),
    [projects, looks, keep, notify],
  );
  return <LooksContext.Provider value={value}>{children}</LooksContext.Provider>;
}

export function useLooks(): Looks {
  return useContext(LooksContext);
}

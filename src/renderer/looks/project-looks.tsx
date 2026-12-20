import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  loaded: boolean;
  faceOf: (projectId: string) => ProjectFace | undefined;
  save: (projectId: string, hue: ProjectHue, seed: number) => void;
  chooseImage: (projectId: string) => Promise<void>;
  clearImage: (projectId: string) => void;
}
interface LooksProviderProps {
  projects: readonly ProjectView[] | undefined;
  copies: readonly ProjectView[];
  ownerOf: (copyId: string) => string | undefined;
  notify: Notify;
  children: ReactNode;
}

const listFailure = "Satellite couldn't read the project icons, so each shows its glyph for now.";

const LooksContext = createContext<Looks>({
  loaded: false,
  faceOf: () => undefined,
  save: () => undefined,
  chooseImage: () => Promise.resolve(),
  clearImage: () => undefined,
});

export function defaultFace(name: string): ProjectFace {
  return { name, hue: defaultHue(name), seed: 0, image: null };
}

export function LooksProvider({ projects, copies, ownerOf, notify, children }: LooksProviderProps) {
  const [looks, setLooks] = useState<ReadonlyMap<string, ProjectLook>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const clock = useRef(0);
  const confirmed = useRef(new Map<string, { look: ProjectLook; at: number }>());
  const saves = useRef(new Map<string, number>());
  const ids = (projects ?? []).map(({ id }) => id).join(" ");
  const confirm = useCallback((look: ProjectLook) => {
    clock.current += 1;
    confirmed.current.set(look.projectId, { look, at: clock.current });
  }, []);
  const keep = useCallback(
    (look: ProjectLook) => {
      confirm(look);
      setLooks((current) => new Map(current).set(look.projectId, look));
    },
    [confirm],
  );
  useEffect(() => {
    if (ids === "") return;
    let stale = false;
    const askedAt = clock.current;
    void invoke("looks.list", {}).then((result) => {
      if (stale) return;
      setLoaded(true);
      if (!result.ok) {
        notify(listFailure, "notice");
        return;
      }
      const fresh = result.value.looks.filter(
        ({ projectId }) => (confirmed.current.get(projectId)?.at ?? 0) <= askedAt,
      );
      for (const look of fresh) confirmed.current.set(look.projectId, { look, at: askedAt });
      setLooks((current) => {
        const next = new Map(current);
        for (const look of fresh) {
          if (saves.current.has(look.projectId)) continue;
          next.set(look.projectId, look);
        }
        return next;
      });
    });
    return () => {
      stale = true;
    };
  }, [ids, notify]);
  const value = useMemo<Looks>(
    () => ({
      loaded,
      faceOf: (projectId) => {
        const owner = ownerOf(projectId) ?? projectId;
        const project = projects?.find(({ id }) => id === owner);
        if (project === undefined) {
          const copy = copies.find(({ id }) => id === projectId);
          return copy && defaultFace(copy.name);
        }
        const look = looks.get(owner);
        return look === undefined ? defaultFace(project.name) : { ...look, name: project.name };
      },
      save: (projectId, hue, seed) => {
        const request = (saves.current.get(projectId) ?? 0) + 1;
        saves.current.set(projectId, request);
        const image = looks.get(projectId)?.image ?? null;
        setLooks((current) => new Map(current).set(projectId, { projectId, hue, seed, image }));
        void invoke("looks.save", { projectId, hue, seed }).then((result) => {
          const latest = saves.current.get(projectId) === request;
          if (latest) saves.current.delete(projectId);
          if (result.ok) {
            if (latest) keep(result.value.look);
            else confirm(result.value.look);
            return;
          }
          notify(result.error.message, "error");
          if (!latest) return;
          const last = confirmed.current.get(projectId)?.look;
          setLooks((current) => {
            const next = new Map(current);
            if (last === undefined) next.delete(projectId);
            else next.set(projectId, last);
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
    [projects, copies, ownerOf, looks, loaded, confirm, keep, notify],
  );
  return <LooksContext.Provider value={value}>{children}</LooksContext.Provider>;
}

export function useLooks(): Looks {
  return useContext(LooksContext);
}

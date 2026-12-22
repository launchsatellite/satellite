import { useCallback, useEffect, useRef, useState } from "react";
import { isWatched, onWatchedChange } from "../bridge/watch-news.ts";
import type {
  BridgeRequest,
  ProjectView,
  WorkspaceRef,
  WorkspaceView,
} from "../../shared/bridge-contract.ts";
import { movedBefore } from "../../shared/project-order.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { createSchedule, type ScheduleAnswer } from "../ui/refresh-schedule.ts";
import type { Notify } from "../ui/toast.tsx";

const listFailure = "Satellite couldn't read the project list. It keeps trying.";

function isVisible(): boolean {
  return document.visibilityState === "visible";
}

export function workspaceLabel(project: ProjectView, workspace: WorkspaceView): string {
  if (project.missing !== null || workspace.unread === true)
    return workspace.branch ?? workspace.name ?? "main";
  return workspace.branch ?? workspace.name ?? "Detached";
}

function withKept(
  current: readonly ProjectView[] | undefined,
  answered: readonly ProjectView[],
): ProjectView[] {
  const before = new Map(
    current
      ?.filter(({ missing }) => missing === null)
      .map((project) => [project.id, project.workspaces]),
  );
  return answered.map((project) => ({
    ...project,
    workspaces: project.workspaces.map((workspace) =>
      workspace.unread === true
        ? (before.get(project.id)?.find(({ key }) => key === workspace.key) ?? workspace)
        : workspace,
    ),
  }));
}

export function useProjects(notify: Notify): {
  projects: ProjectView[] | undefined;
  add: () => Promise<WorkspaceRef | undefined>;
  drop: (path: string) => Promise<WorkspaceRef | undefined>;
  clone: (repository: string) => Promise<{ project: ProjectView; folder: string } | undefined>;
  remove: (projectId: string) => Promise<number | undefined>;
  move: (projectId: string, before: string | null) => void;
  upsertWorkspace: (projectId: string, workspace: WorkspaceView) => void;
  dropWorkspace: (projectId: string, key: string) => void;
  refresh: () => void;
} {
  const [projects, setProjects] = useState<ProjectView[]>();
  const changes = useRef(0);
  const removing = useRef(new Set<string>());
  const moving = useRef(0);
  const watchedIds = useRef<string[]>([]);
  const refresher = useRef<() => void>(() => undefined);
  const refresh = useCallback(() => {
    refresher.current();
  }, []);
  useEffect(() => {
    let stopped = false;
    let failing = false;
    let roundEnded: () => void = () => undefined;
    const read = async (request: BridgeRequest<"projects.list">): Promise<ScheduleAnswer> => {
      for (;;) {
        const startedAt = changes.current;
        const result = await invoke("projects.list", request);
        if (stopped) return { files: false, key: "" };
        if (!result.ok || !result.value.reading) roundEnded();
        if (!result.ok) {
          if (!failing) notify(listFailure, "error");
          failing = true;
          return { files: false, key: "" };
        }
        failing = false;
        if (result.value.notice !== null) notify(result.value.notice, "notice");
        for (const sentence of result.value.dropped) notify(sentence, "notice");
        if (moving.current > 0) return { files: true, key: "" };
        if (startedAt === changes.current) {
          watchedIds.current = result.value.projects.map(({ id }) => id);
          const key = JSON.stringify(result.value.projects);
          setProjects((current) => {
            const next = withKept(current, result.value.projects);
            return JSON.stringify(current) === JSON.stringify(next) ? current : next;
          });
          return { files: true, key };
        }
      }
    };
    const readAll = async (): Promise<ScheduleAnswer> => {
      const ended = new Promise<void>((resolve) => {
        roundEnded = resolve;
      });
      const answer = await read({});
      await ended;
      return answer;
    };
    const schedule = createSchedule({
      visible: isVisible,
      focused: () => document.hasFocus(),
      watched: () => isWatched(watchedIds.current),
      now: () => performance.now(),
      after: (ms, run) => {
        const timer = setTimeout(run, ms);
        return () => {
          clearTimeout(timer);
        };
      },
      read: readAll,
    });
    const onVisibility = () => {
      if (isVisible()) schedule.refresh();
      else schedule.hide();
    };
    refresher.current = schedule.refresh;
    window.addEventListener("focus", schedule.refresh);
    document.addEventListener("visibilitychange", onVisibility);
    const unread = subscribe("projects.read", () => {
      void read({ only: [] });
    });
    schedule.start();
    const unwatch = onWatchedChange((changed) => {
      schedule.nudge();
      if (isVisible()) void read({ only: [...changed] });
    });
    return () => {
      stopped = true;
      unread();
      unwatch();
      schedule.stop();
      refresher.current = () => undefined;
      window.removeEventListener("focus", schedule.refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [notify]);
  const added = useCallback((project: ProjectView) => {
    changes.current += 1;
    setProjects((current = []) =>
      current.some(({ id }) => id === project.id)
        ? current.map((listed) => (listed.id === project.id ? project : listed))
        : [...current, project],
    );
    if (project.workspaces.some(({ unread }) => unread === true)) refresher.current();
    const ref: WorkspaceRef = { projectId: project.id, workspace: "main" };
    return ref;
  }, []);
  const add = useCallback(async () => {
    const result = await invoke("projects.choose", {});
    if (!result.ok) {
      notify(result.error.message, "error");
      return undefined;
    }
    if (result.value.outcome === "canceled") return undefined;
    return added(result.value.project);
  }, [notify, added]);
  const drop = useCallback(
    async (path: string) => {
      const result = await invoke("projects.drop", { path });
      if (!result.ok) {
        notify(result.error.message, "error");
        return undefined;
      }
      return added(result.value.project);
    },
    [notify, added],
  );
  const clone = useCallback(
    async (repository: string) => {
      const result = await invoke("cloud.clone", { repository });
      if (!result.ok) {
        notify(result.error.message, "error");
        return undefined;
      }
      if (result.value.outcome === "canceled") return undefined;
      added(result.value.project);
      return result.value;
    },
    [notify, added],
  );
  const remove = useCallback(
    async (projectId: string) => {
      if (removing.current.has(projectId)) return undefined;
      removing.current.add(projectId);
      const result = await invoke("projects.remove", { projectId }).finally(() => {
        removing.current.delete(projectId);
      });
      if (!result.ok) {
        notify(result.error.message, "error");
        return undefined;
      }
      changes.current += 1;
      setProjects((current) => current?.filter((project) => project.id !== projectId));
      return result.value.forgotWorkspaces;
    },
    [notify],
  );
  const changeWorkspaces = useCallback(
    (projectId: string, change: (workspaces: WorkspaceView[]) => WorkspaceView[]) => {
      changes.current += 1;
      setProjects((current) =>
        current?.map((project) =>
          project.id === projectId
            ? { ...project, workspaces: change(project.workspaces) }
            : project,
        ),
      );
    },
    [],
  );
  const upsertWorkspace = useCallback(
    (projectId: string, workspace: WorkspaceView) => {
      changeWorkspaces(projectId, (workspaces) =>
        workspaces.some((listed) => listed.key === workspace.key)
          ? workspaces.map((listed) => (listed.key === workspace.key ? workspace : listed))
          : [...workspaces, workspace],
      );
    },
    [changeWorkspaces],
  );
  const dropWorkspace = useCallback(
    (projectId: string, key: string) => {
      changeWorkspaces(projectId, (workspaces) =>
        workspaces.filter((listed) => listed.key !== key),
      );
    },
    [changeWorkspaces],
  );
  const move = useCallback(
    (projectId: string, before: string | null) => {
      if (projectId === before) return;
      changes.current += 1;
      moving.current += 1;
      setProjects((current) =>
        current === undefined ? current : (movedBefore(current, projectId, before) ?? current),
      );
      void invoke("projects.move", { projectId, before }).then((result) => {
        moving.current -= 1;
        changes.current += 1;
        if (!result.ok) notify(result.error.message, "error");
        refresher.current();
      });
    },
    [notify],
  );
  return { projects, add, drop, clone, remove, move, upsertWorkspace, dropWorkspace, refresh };
}

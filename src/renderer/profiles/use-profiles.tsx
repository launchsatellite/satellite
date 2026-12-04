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
import type { BridgeResponse, ProfileView } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import type { Notify } from "../ui/toast.tsx";

type Listed = BridgeResponse<"profiles.list">;
export interface Profiles {
  loaded: boolean;
  profiles: readonly ProfileView[];
  used: Listed["used"];
  elsewhere: number;
  notice: string | null;
  profileOf: (projectId: string) => ProfileView | undefined;
  unpicked: (projectId: string) => "gone" | "unsure" | undefined;
  refresh: () => Promise<void>;
}

const listFailure = "Satellite couldn't read your profiles. Open Settings, Profiles to try again.";

const ProfilesContext = createContext<Profiles>({
  loaded: false,
  profiles: [],
  used: [],
  elsewhere: 0,
  notice: null,
  profileOf: () => undefined,
  unpicked: () => undefined,
  refresh: () => Promise.resolve(),
});

export function useProfileList(
  projects: readonly { id: string }[] | undefined,
  notify: Notify,
): Profiles {
  const [listed, setListed] = useState<Listed | null>(null);
  const asked = useRef(0);
  const ids = (projects ?? []).map(({ id }) => id).join(" ");
  const list = useCallback(() => {
    asked.current += 1;
    const mine = asked.current;
    return invoke("profiles.list", {}).then((result) => {
      if (mine !== asked.current) return;
      if (result.ok) setListed(result.value);
      else notify(listFailure, "error");
    });
  }, [notify]);
  useEffect(() => {
    void list();
  }, [ids, list]);
  return useMemo<Profiles>(() => {
    const profiles = listed?.profiles ?? [];
    const used = listed?.used ?? [];
    return {
      loaded: listed !== null,
      profiles,
      used,
      elsewhere: new Set([
        ...used.map(({ projectId }) => projectId),
        ...(listed?.gone ?? []),
        ...(listed?.unsure ?? []),
      ]).size,
      notice: listed?.notice ?? null,
      profileOf: (projectId) => {
        const entry = used.find((candidate) => candidate.projectId === projectId);
        return entry === undefined ? undefined : profiles.find(({ id }) => id === entry.profileId);
      },
      unpicked: (projectId) => {
        if (listed?.gone.includes(projectId) === true) return "gone";
        return listed?.unsure.includes(projectId) === true ? "unsure" : undefined;
      },
      refresh: list,
    };
  }, [listed, list]);
}

export function ProfilesProvider({ value, children }: { value: Profiles; children: ReactNode }) {
  return <ProfilesContext.Provider value={value}>{children}</ProfilesContext.Provider>;
}

export function useProfiles(): Profiles {
  return useContext(ProfilesContext);
}

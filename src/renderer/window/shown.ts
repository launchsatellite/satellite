export type Shown =
  | { kind: "settings"; section?: string }
  | { kind: "profile"; id: string | null; key: string }
  | { kind: "agents" }
  | { kind: "inbox" }
  | { kind: "repo"; projectId: string; section?: string }
  | { kind: "new-workspace"; projectId: string }
  | { kind: "cloud-copy"; projectId: string }
  | { kind: "copy-settings"; copyId: string };

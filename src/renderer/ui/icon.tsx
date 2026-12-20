import type { ReactNode } from "react";

export type IconName =
  | "plus"
  | "compose"
  | "search"
  | "close"
  | "refresh"
  | "branch"
  | "folder"
  | "keys"
  | "check"
  | "archive"
  | "bell"
  | "inbox"
  | "running"
  | "terminal"
  | "agents"
  | "chevron-right"
  | "arrow-left"
  | "update"
  | "chevron-down"
  | "sidebar"
  | "rail"
  | "diff"
  | "pull-request"
  | "settings"
  | "more"
  | "info"
  | "image"
  | "minus"
  | "profile"
  | "extension"
  | "cloud"
  | "computer"
  | "stop"
  | "trash";

const shapes: Record<IconName, ReactNode> = {
  cloud: (
    <path d="M4.75 12.25h6.75a2.75 2.75 0 0 0 .35-5.48A3.75 3.75 0 0 0 4.6 6.1a3.1 3.1 0 0 0 .15 6.15z" />
  ),
  computer: (
    <>
      <rect x="3" y="3.5" width="10" height="7" rx="1" />
      <path d="M1.5 12.5h13" />
    </>
  ),
  stop: <rect x="4" y="4" width="8" height="8" rx="1.5" />,
  trash: <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5" />,
  plus: <path d="M8 3v10M3 8h10" />,
  compose: (
    <>
      <path d="M8.5 2.75H4.75a2 2 0 0 0-2 2v6.5a2 2 0 0 0 2 2h6.5a2 2 0 0 0 2-2V7.5" />
      <path d="m7 9 .5-2 5-5 1.5 1.5-5 5z" />
    </>
  ),
  minus: <path d="M3.5 8h9" />,
  profile: (
    <>
      <circle cx="8" cy="5.5" r="2.5" />
      <path d="M3.25 13.5c.75-2.35 2.5-3.5 4.75-3.5s4 1.15 4.75 3.5" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.25 10.25 3.5 3.5" />
    </>
  ),
  more: (
    <g fill="currentColor" stroke="none">
      <circle cx="3.5" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.5" cy="8" r="1.25" />
    </g>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 7.5v3.25M8 5.25h.01" />
    </>
  ),
  image: (
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <circle cx="6" cy="6.5" r="1.25" />
      <path d="m2.5 12 3.5-3.5 2.5 2.5 2-2 3 3" />
    </>
  ),
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  extension: <rect x="2.75" y="2.75" width="10.5" height="10.5" rx="2.5" />,
  refresh: <path d="M13 8a5 5 0 1 1-1.46-3.54M13 2.75v2.5h-2.5" />,
  branch: (
    <>
      <circle cx="5" cy="3.75" r="1.5" />
      <circle cx="5" cy="12.25" r="1.5" />
      <circle cx="11" cy="5.5" r="1.5" />
      <path d="M5 5.25v5.5M11 7c0 2.5-2 3-6 3.75" />
    </>
  ),
  folder: (
    <path d="M2 4.75a1.5 1.5 0 0 1 1.5-1.5H6l1.5 1.5h5a1.5 1.5 0 0 1 1.5 1.5v5.5a1.5 1.5 0 0 1-1.5 1.5h-9a1.5 1.5 0 0 1-1.5-1.5z" />
  ),
  keys: (
    <>
      <rect x="2" y="4" width="12" height="8" rx="2" />
      <path d="M4.25 6.75h.01M6.75 6.75h.01M9.25 6.75h.01M11.75 6.75h.01M5 9.5h6" />
    </>
  ),
  check: <path d="m3.5 8.5 3 3 6-7" />,
  archive: (
    <>
      <rect x="2" y="2.75" width="12" height="3.25" rx="1" />
      <path d="M3 6v6.25c0 .55.45 1 1 1h8c.55 0 1-.45 1-1V6M6.5 8.75h3" />
    </>
  ),
  bell: <path d="M4 10.5v-4a4 4 0 0 1 8 0v4l1.25 1.5H2.75zM6.5 13.75h3" />,
  inbox: (
    <>
      <path d="M2.25 8.75h3.25l1 1.75h3l1-1.75h3.25" />
      <path d="M4.6 3h6.8a1 1 0 0 1 .95.7l1.4 4.55v3.5a1.5 1.5 0 0 1-1.5 1.5H3.75a1.5 1.5 0 0 1-1.5-1.5v-3.5L3.65 3.7A1 1 0 0 1 4.6 3z" />
    </>
  ),
  running: <path d="M5.5 3.5v9l7-4.5z" />,
  terminal: <path d="m3.5 4.5 3.5 3.5-3.5 3.5M8.5 11.5h4" />,
  agents: (
    <>
      <rect x="2.25" y="2.25" width="4.5" height="4.5" rx="1" />
      <rect x="9.25" y="2.25" width="4.5" height="4.5" rx="1" />
      <rect x="2.25" y="9.25" width="4.5" height="4.5" rx="1" />
      <rect x="9.25" y="9.25" width="4.5" height="4.5" rx="1" />
    </>
  ),
  "chevron-right": <path d="m6 3.5 4.5 4.5L6 12.5" />,
  "arrow-left": <path d="M13 8H3M7 4 3 8l4 4" />,
  update: <path d="M8 11V2.75M4.5 6.25 8 2.75l3.5 3.5M3 13.25h10" />,
  "chevron-down": <path d="M3.5 6 8 10.5 12.5 6" />,
  sidebar: (
    <>
      <rect x="2" y="2.75" width="12" height="10.5" rx="2" />
      <path d="M6.25 2.75v10.5" />
    </>
  ),
  rail: (
    <>
      <rect x="2" y="2.75" width="12" height="10.5" rx="2" />
      <path d="M9.75 2.75v10.5" />
    </>
  ),
  diff: (
    <>
      <rect x="2.75" y="2" width="10.5" height="12" rx="2" />
      <path d="M8 4.5v4M6 6.5h4M6 11h4" />
    </>
  ),
  "pull-request": (
    <>
      <circle cx="4.5" cy="3.75" r="1.5" />
      <circle cx="4.5" cy="12.25" r="1.5" />
      <circle cx="11.5" cy="12.25" r="1.5" />
      <path d="M4.5 5.25v5.5M11.5 10.75V7a2 2 0 0 0-2-2H7M8.5 3.5 7 5l1.5 1.5" />
    </>
  ),
  settings: (
    <>
      <circle cx="10.25" cy="5" r="1.75" />
      <circle cx="5.75" cy="11" r="1.75" />
      <path d="M2 5h6.5M12 5h2M2 11h2M7.5 11h6.5" />
    </>
  ),
};

export function Icon({ name, size = 14 }: { name: IconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="flex-none"
    >
      {shapes[name]}
    </svg>
  );
}

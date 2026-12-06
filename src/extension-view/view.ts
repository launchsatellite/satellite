import type {
  ViewContext,
  ViewErrorCode,
  ViewEventName,
  ViewStoreChange,
} from "../shared/extensions/view-messages.ts";

type Unsubscribe = () => void;
type ThemeType = "light" | "dark";
interface ShownTheme {
  type: ThemeType;
  tokens: Readonly<Record<string, string>>;
}
interface StoreOptions {
  shared?: boolean;
  project?: string;
}
interface Waiting {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}
interface Outgoing {
  satellite: 1;
  kind: "call";
  id: number;
  method: string;
  params: Record<string, unknown>;
}
interface Listeners {
  context: Set<(context: ViewContext) => void>;
  theme: Set<(theme: ShownTheme) => void>;
  store: Set<(change: ViewStoreChange) => void>;
  hide: Set<(value: undefined) => unknown>;
  helper: Set<(message: unknown) => void>;
  helperExit: Set<(value: undefined) => void>;
}

const errorCodes: readonly ViewErrorCode[] = [
  "invalid",
  "no-project",
  "limit",
  "not-found",
  "refused",
  "failed",
];
const tokenName = /^[a-z][a-z0-9-]{0,40}$/;
const tokenChars = 1000;

const parent = window.parent;
const waiting = new Map<number, Waiting>();
const queued: Outgoing[] = [];
const listeners: Listeners = {
  context: new Set(),
  theme: new Set(),
  store: new Set(),
  hide: new Set(),
  helper: new Set(),
  helperExit: new Set(),
};
const applied = new Set<string>();
let parentOrigin: string | null = null;
let nextId = 1;
let extensionId = "";
let hasHelper = false;
let viewId = "";
let themeType: ThemeType = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
let themeTokens: Readonly<Record<string, string>> = Object.freeze({});

const pressFirst = "A view can copy only right after you press something in it.";

class SatelliteError extends Error {
  readonly code: ViewErrorCode;
  constructor(code: ViewErrorCode, message: string) {
    super(message);
    this.name = "SatelliteError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrorCode(value: unknown): value is ViewErrorCode {
  return errorCodes.some((code) => code === value);
}

function isStoreChange(value: unknown): value is ViewStoreChange {
  return (
    isRecord(value) &&
    typeof value["name"] === "string" &&
    typeof value["shared"] === "boolean" &&
    (value["project"] === null || typeof value["project"] === "string")
  );
}

function contextOf(value: unknown): ViewContext | undefined {
  if (!isRecord(value)) return undefined;
  const { project, workspace } = value;
  const projectOk =
    project === null ||
    (isRecord(project) &&
      typeof project["id"] === "string" &&
      typeof project["name"] === "string" &&
      typeof project["folder"] === "string");
  const workspaceOk =
    workspace === null ||
    (isRecord(workspace) &&
      typeof workspace["name"] === "string" &&
      typeof workspace["folder"] === "string" &&
      (workspace["branch"] === null || typeof workspace["branch"] === "string"));
  if (!projectOk || !workspaceOk) return undefined;
  return {
    project:
      project === null
        ? null
        : {
            id: String(project["id"]),
            name: String(project["name"]),
            folder: String(project["folder"]),
          },
    workspace:
      workspace === null
        ? null
        : {
            name: String(workspace["name"]),
            folder: String(workspace["folder"]),
            branch: typeof workspace["branch"] === "string" ? workspace["branch"] : null,
          },
  };
}

function shownTheme(): ShownTheme {
  return Object.freeze({ type: themeType, tokens: themeTokens });
}

function applyTheme(value: unknown): boolean {
  if (!isRecord(value) || (value["type"] !== "light" && value["type"] !== "dark")) return false;
  const tokens = value["tokens"];
  if (!isRecord(tokens)) return false;
  const root = document.documentElement;
  const next = new Set<string>();
  for (const [name, token] of Object.entries(tokens)) {
    if (!tokenName.test(name) || typeof token !== "string" || token.length > tokenChars) continue;
    root.style.setProperty(`--${name}`, token);
    next.add(name);
  }
  for (const name of applied) if (!next.has(name)) root.style.removeProperty(`--${name}`);
  applied.clear();
  for (const name of next) applied.add(name);
  themeTokens = Object.freeze(
    Object.fromEntries([...next].map((name) => [name, root.style.getPropertyValue(`--${name}`)])),
  );
  themeType = value["type"];
  root.dataset["theme"] = themeType;
  root.style.colorScheme = themeType;
  return true;
}

function send(message: Outgoing): void {
  if (parentOrigin === null) queued.push(message);
  else parent.postMessage(message, parentOrigin);
}

function call(method: string, params: Record<string, unknown>): Promise<unknown> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    send({ satellite: 1, kind: "call", id, method, params });
  });
}

function listen<T>(set: Set<(value: T) => void>, listener: (value: T) => void): Unsubscribe {
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

function emit<T>(set: Set<(value: T) => void>, value: T): void {
  for (const listener of [...set]) {
    try {
      listener(value);
    } catch (error) {
      console.error(error);
    }
  }
}

function settle(message: Record<string, unknown>): void {
  const id = message["id"];
  if (typeof id !== "number") return;
  const pending = waiting.get(id);
  if (pending === undefined) return;
  waiting.delete(id);
  if (message["ok"] === true) {
    pending.resolve(message["value"]);
    return;
  }
  const error = isRecord(message["error"]) ? message["error"] : {};
  const code = isErrorCode(error["code"]) ? error["code"] : "failed";
  const text = typeof error["message"] === "string" ? error["message"] : "Satellite refused that.";
  pending.reject(new SatelliteError(code, text));
}

async function hide(): Promise<void> {
  await Promise.allSettled(
    [...listeners.hide].map(async (listener) => {
      await listener(undefined);
    }),
  );
  if (parentOrigin !== null) parent.postMessage({ satellite: 1, kind: "hidden" }, parentOrigin);
}

function onEvent(name: unknown, payload: unknown): void {
  const eventName: ViewEventName | undefined =
    name === "context" ||
    name === "theme" ||
    name === "store" ||
    name === "hide" ||
    name === "helper" ||
    name === "helper-exit"
      ? name
      : undefined;
  if (eventName === "hide") {
    void hide();
  } else if (eventName === "context") {
    const context = contextOf(payload);
    if (context !== undefined) emit(listeners.context, context);
  } else if (eventName === "theme") {
    if (applyTheme(payload)) emit(listeners.theme, shownTheme());
  } else if (eventName === "helper" && typeof payload === "string") {
    try {
      emit(listeners.helper, JSON.parse(payload));
    } catch {
      return;
    }
  } else if (eventName === "helper-exit") {
    emit(listeners.helperExit, undefined);
  } else if (eventName === "store" && isStoreChange(payload)) {
    emit(listeners.store, { name: payload.name, shared: payload.shared, project: payload.project });
  }
}

function receive(event: MessageEvent): void {
  if (event.source !== parent) return;
  if (parentOrigin !== null && event.origin !== parentOrigin) return;
  const message: unknown = event.data;
  if (!isRecord(message) || message["satellite"] !== 1) return;
  if (message["kind"] === "init" && parentOrigin === null) {
    if (typeof message["extensionId"] !== "string" || typeof message["viewId"] !== "string") return;
    extensionId = message["extensionId"];
    viewId = message["viewId"];
    hasHelper = message["helper"] === true;
    if (applyTheme(message["theme"])) emit(listeners.theme, shownTheme());
    parentOrigin = event.origin;
    for (const each of queued.splice(0)) parent.postMessage(each, parentOrigin);
    return;
  }
  if (parentOrigin === null) return;
  if (message["kind"] === "result") settle(message);
  else if (message["kind"] === "event") onEvent(message["name"], message["payload"]);
}

function stored(options: StoreOptions | undefined): { shared: boolean; project?: string } {
  const shared = options?.shared === true;
  const project = options?.project;
  return shared || typeof project !== "string" ? { shared } : { shared, project };
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function names(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((each) => typeof each === "string") : [];
}

const store = Object.freeze({
  read: (name: string, options?: StoreOptions) =>
    call("store.read", { name, ...stored(options) }).then(textOrNull),
  write: (name: string, text: string, options?: StoreOptions) =>
    call("store.write", { name, text, ...stored(options) }).then(() => undefined),
  list: (options?: StoreOptions) => call("store.list", stored(options)).then(names),
  remove: (name: string, options?: StoreOptions) =>
    call("store.remove", { name, ...stored(options) }).then(() => undefined),
  onChange: (listener: (change: ViewStoreChange) => void) => listen(listeners.store, listener),
});

function helperText(message: unknown): string {
  const text: unknown = JSON.stringify(message);
  if (typeof text !== "string") throw new SatelliteError("invalid", "A helper message is JSON.");
  return text;
}

const helper = Object.freeze({
  send: (message: unknown) =>
    Promise.resolve()
      .then(() => helperText(message))
      .then((text) => call("helper.send", { text }))
      .then(() => undefined),
  onMessage: (listener: (message: unknown) => void) => listen(listeners.helper, listener),
  onExit: (listener: () => void) => listen(listeners.helperExit, listener),
  restart: () => call("helper.restart", {}).then(() => undefined),
});

const satellite = Object.freeze({
  apiVersion: 1,
  get extensionId() {
    return extensionId;
  },
  get viewId() {
    return viewId;
  },
  context: () =>
    call("context", {}).then((value) => contextOf(value) ?? { project: null, workspace: null }),
  onContext: (listener: (context: ViewContext) => void) => listen(listeners.context, listener),
  theme: shownTheme,
  onTheme: (listener: (theme: ShownTheme) => void) => listen(listeners.theme, listener),
  store,
  copy: (text: string) =>
    navigator.clipboard.writeText(text).catch(() => {
      throw new SatelliteError("refused", pressFirst);
    }),
  open: (url: string) => call("open", { url }).then(() => undefined),
  onHide: (listener: () => unknown) => listen(listeners.hide, listener),
  get helper() {
    return hasHelper ? helper : null;
  },
});

Object.defineProperty(window, "satellite", {
  value: satellite,
  writable: false,
  configurable: false,
  enumerable: true,
});
window.addEventListener("message", receive);
parent.postMessage({ satellite: 1, kind: "ready" }, "*");

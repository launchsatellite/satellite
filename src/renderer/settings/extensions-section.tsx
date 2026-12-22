import { Menu } from "@base-ui/react/menu";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { BridgeResult, ExtensionView } from "../../shared/bridge-contract.ts";
import {
  githubRepository,
  officialExtensions,
  officialFrom,
  releaseTag,
} from "../../shared/extensions/official.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { ExtensionIcon } from "../ui/extension-icon.tsx";
import { Icon } from "../ui/icon.tsx";
import { Input } from "../ui/input.tsx";
import { MenuItem, menuLine, menuLook } from "../ui/menu.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { VisibleName } from "../ui/visible-name.tsx";

type Run = (call: () => Promise<BridgeResult<unknown>>) => Promise<boolean>;
type Place = (call: () => Promise<BridgeResult<{ asks: string | null }>>) => Promise<boolean>;

const note = "text-[12px] text-dim";
const onOff = (testId: string) =>
  [
    { value: "on", label: "On", testId: `${testId}-on` },
    { value: "off", label: "Off", testId: `${testId}-off` },
  ] as const;

function folderApp(): string {
  if (navigator.userAgent.includes("Mac")) return "Finder";
  return navigator.userAgent.includes("Windows") ? "Explorer" : "Files";
}

function testKey(id: string): string {
  return id.replaceAll(".", "_");
}

function details(extension: ExtensionView): string {
  const { source, views } = extension;
  const from = source.kind === "github" ? source.repository : "Local";
  const places = new Set(views.map((view) => view.in));
  const shows = [places.has("rail") && "Rail", places.has("tab") && "Tab"].filter(Boolean);
  return [
    from,
    extension.version,
    shows.join(" and "),
    extension.helper && "Helper",
    !extension.available && "Not available here",
  ]
    .filter(Boolean)
    .join(" · ");
}

async function foundUpdates(): Promise<ReadonlyMap<string, string> | undefined> {
  const result = await invoke("extensions.check-updates", { id: null });
  if (!result.ok) return undefined;
  return new Map(result.value.updates.map(({ id, tag }) => [id, tag]));
}

function GithubForm({ onDone, place }: { onDone: () => void; place: Place }) {
  const [repository, setRepository] = useState("");
  const [tag, setTag] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const install = async () => {
    const asked = repository.trim();
    const pinned = tag.trim() === "" ? null : tag.trim();
    if (!githubRepository.safeParse(asked).success) {
      setProblem("Write the repository as owner/repo.");
      return;
    }
    if (pinned !== null && !releaseTag.safeParse(pinned).success) {
      setProblem("That tag isn't one GitHub allows.");
      return;
    }
    if (await place(() => invoke("extensions.add-github", { repository: asked, tag: pinned }))) {
      onDone();
    }
  };
  const press = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onDone();
    }
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) void install();
  };
  return (
    <div
      role="group"
      aria-label="Add from GitHub"
      data-testid="extensions-github-form"
      onKeyDown={press}
      className="flex flex-col gap-2"
    >
      <div className="flex gap-2">
        <Input
          testId="extensions-github-repository"
          aria-label="Repository"
          placeholder="owner/repo"
          value={repository}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setRepository(event.target.value);
            setProblem(null);
          }}
          className="min-w-0 flex-1 font-mono text-[12px]"
        />
        <Input
          testId="extensions-github-tag"
          aria-label="Tag"
          placeholder="Latest release"
          value={tag}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setTag(event.target.value);
            setProblem(null);
          }}
          className="w-[140px] font-mono text-[12px]"
        />
      </div>
      {problem !== null && (
        <p role="alert" className="text-[12px] text-danger">
          {problem}
        </p>
      )}
      <p className={note}>
        Satellite installs extension.zip from the release through gh, only when a workflow of that
        repository attested it on that tag.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="small" onClick={onDone} testId="extensions-github-cancel">
          Cancel
        </Button>
        <Button size="small" onClick={() => void install()} testId="extensions-github-install">
          Install
        </Button>
      </div>
    </div>
  );
}

function RowMenu({
  extension,
  first,
  last,
  testId,
  onPick,
}: {
  extension: ExtensionView;
  first: boolean;
  last: boolean;
  testId: string;
  onPick: (action: "check" | "reload" | "up" | "down" | "reveal" | "remove") => void;
}) {
  const picked = useRef<() => void>(undefined);
  const item = (label: string, action: Parameters<typeof onPick>[0], disabled = false) => (
    <MenuItem
      label={label}
      testId={`${testId}-${action}`}
      disabled={disabled}
      danger={action === "remove"}
      onClick={() => {
        picked.current = () => {
          onPick(action);
        };
      }}
    />
  );
  return (
    <Menu.Root
      modal={false}
      onOpenChangeComplete={(open) => {
        if (open) return;
        picked.current?.();
        picked.current = undefined;
      }}
    >
      <Menu.Trigger
        data-testid={`${testId}-menu`}
        aria-label={`More for ${visibleText(extension.name)}`}
        className="inline-flex size-7 flex-none items-center justify-center rounded-[6px] text-fg2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-popup-open:bg-hover"
      >
        <Icon name="more" />
      </Menu.Trigger>
      <Menu.Portal data-popup="">
        <Menu.Positioner side="bottom" align="end" sideOffset={4} className="z-[60] outline-none">
          <Menu.Popup className={menuLook}>
            {extension.source.kind === "github"
              ? item("Check for updates", "check")
              : item("Reload", "reload")}
            {item("Move up", "up", first)}
            {item("Move down", "down", last)}
            {item(`Show in ${folderApp()}`, "reveal")}
            {menuLine}
            {item("Remove…", "remove")}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function ExtensionsSection() {
  const [extensions, setExtensions] = useState<readonly ExtensionView[]>([]);
  const [updates, setUpdates] = useState<ReadonlyMap<string, string>>(new Map());
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ExtensionView | null>(null);

  useEffect(() => {
    const stop = subscribe("extensions.changed", ({ extensions: next }) => {
      setExtensions(next);
    });
    void invoke("extensions.list", {}).then((result) => {
      if (result.ok) {
        setExtensions(result.value.extensions);
        setSaid(result.value.notice);
      }
    });
    void foundUpdates().then((found) => {
      if (found !== undefined) setUpdates(found);
    });
    return stop;
  }, []);

  const readUpdates = async () => {
    const found = await foundUpdates();
    if (found !== undefined) setUpdates(found);
  };

  const attempt = async <T,>(call: () => Promise<BridgeResult<T>>) => {
    if (busy) return undefined;
    setBusy(true);
    setSaid(null);
    const result = await call();
    setBusy(false);
    if (!result.ok) setSaid(result.error.message);
    return result;
  };
  const run: Run = async (call) => (await attempt(call))?.ok === true;

  const place: Place = async (call) => {
    const placed = await attempt(call);
    if (placed?.ok !== true) return false;
    const { asks } = placed.value;
    if (asks !== null) await run(() => invoke("extensions.set-on", { id: asks, on: true }));
    return true;
  };

  const check = async (id: string) => {
    setSaid(null);
    const result = await invoke("extensions.check-updates", { id });
    if (!result.ok) {
      setSaid(result.error.message);
      return;
    }
    const found = result.value.updates.find((update) => update.id === id);
    setUpdates((current) => {
      const next = new Map(current);
      if (found === undefined) next.delete(id);
      else next.set(id, found.tag);
      return next;
    });
    if (found === undefined) setSaid("That extension is up to date.");
  };

  const installedIds = new Set(extensions.map(({ id }) => id));
  const offered = officialExtensions.filter(({ id }) => !installedIds.has(id));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`min-w-[200px] flex-1 ${note}`}>
          Views of your own in the rail or beside your sessions. A view reaches neither your files
          nor the web.
        </p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="small"
            disabled={busy || adding}
            onClick={() => {
              setAdding(true);
            }}
            testId="extensions-add-github"
          >
            Add from GitHub
          </Button>
          <Button
            variant="secondary"
            size="small"
            disabled={busy}
            onClick={() => void place(() => invoke("extensions.add-folder", {}))}
            testId="extensions-add-folder"
          >
            Add from a folder
          </Button>
        </div>
      </div>
      {adding && (
        <GithubForm
          place={place}
          onDone={() => {
            setAdding(false);
          }}
        />
      )}
      {said !== null && (
        <p role="status" data-testid="extensions-said" className="text-[12px] text-fg2">
          {visibleText(said)}
        </p>
      )}
      {busy && (
        <p role="status" data-testid="extensions-busy" className={note}>
          Working on it…
        </p>
      )}
      {offered.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 className="text-[12px] font-semibold text-fg2">From Satellite</h4>
          {offered.map((official) => (
            <div
              key={official.id}
              data-testid={`extensions-official-${testKey(official.id)}`}
              className="flex min-h-10 items-center justify-between gap-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <ExtensionIcon icon={null} />
                <div className="flex min-w-0 flex-col">
                  <span className="text-[13px] text-fg">{official.name}</span>
                  <span className={note}>{official.description}</span>
                </div>
              </div>
              <Segmented
                label={official.name}
                value="off"
                options={onOff(`extensions-official-${testKey(official.id)}`)}
                onChange={(value) => {
                  if (value === "on" && !busy) {
                    void place(() =>
                      invoke("extensions.add-github", {
                        repository: official.repository,
                        tag: null,
                      }),
                    );
                  }
                }}
              />
            </div>
          ))}
        </div>
      )}
      {extensions.map((extension, index) => {
        const testId = `extensions-row-${String(index + 1)}`;
        const official =
          extension.source.kind === "github" &&
          officialFrom(extension.id, extension.source.repository) !== undefined;
        const newest = updates.get(extension.id);
        const update =
          extension.source.kind === "github" && newest !== extension.source.tag
            ? newest
            : undefined;
        return (
          <div
            key={extension.id}
            data-testid={testId}
            className="flex min-h-10 items-center justify-between gap-3 border-t border-line pt-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <ExtensionIcon icon={extension.icon} testId={`${testId}-icon`} />
              <div className="flex min-w-0 flex-col">
                <span className="flex items-center gap-1 text-[13px] text-fg">
                  <VisibleName text={extension.name} />
                  {official && (
                    <span className="text-dim" data-testid={`${testId}-official`}>
                      <Icon name="check" />
                    </span>
                  )}
                </span>
                <span className={`truncate ${note}`}>{visibleText(details(extension))}</span>
                {extension.problem !== null && (
                  <span className="text-[12px] text-fg2">{visibleText(extension.problem)}</span>
                )}
              </div>
            </div>
            <div className="flex flex-none items-center gap-2">
              {update !== undefined && (
                <Button
                  variant="secondary"
                  size="small"
                  disabled={busy}
                  onClick={() => {
                    void place(() => invoke("extensions.update", { id: extension.id })).then(
                      readUpdates,
                    );
                  }}
                  testId={`${testId}-update`}
                >
                  {`Update to ${update}`}
                </Button>
              )}
              <Segmented
                label={visibleText(extension.name)}
                value={extension.on ? "on" : "off"}
                options={onOff(testId)}
                onChange={(value) => {
                  void run(() =>
                    invoke("extensions.set-on", { id: extension.id, on: value === "on" }),
                  );
                }}
              />
              <RowMenu
                extension={extension}
                first={index === 0}
                last={index === extensions.length - 1}
                testId={testId}
                onPick={(action) => {
                  const { id } = extension;
                  if (action === "check") void check(id);
                  if (action === "reload") void run(() => invoke("extensions.reload", { id }));
                  if (action === "up" || action === "down") {
                    void run(() => invoke("extensions.move", { id, by: action === "up" ? -1 : 1 }));
                  }
                  if (action === "reveal") void run(() => invoke("extensions.reveal", { id }));
                  if (action === "remove") setRemoving(extension);
                }}
              />
            </div>
          </div>
        );
      })}
      {removing !== null && (
        <Dialog
          title={`Remove ${visibleText(removing.name)}`}
          description={
            removing.source.kind === "folder"
              ? "Everything it saved moves to the Trash. Its own folder stays where it is."
              : "Its files and everything it saved move to the Trash."
          }
          testId="extensions-remove-dialog"
          onClose={() => {
            setRemoving(null);
          }}
          closable
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setRemoving(null);
                }}
                testId="extensions-remove-cancel"
                autoFocus
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setRemoving(null);
                  void run(() => invoke("extensions.remove", { id: removing.id }));
                }}
                testId="extensions-remove-confirm"
              >
                Remove
              </Button>
            </>
          }
        >
          {null}
        </Dialog>
      )}
    </div>
  );
}

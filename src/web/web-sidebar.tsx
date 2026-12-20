import { useState } from "react";
import { CommandButton, useCommands } from "../renderer/commands/commands-context.tsx";
import { CommandRow } from "../renderer/commands/command-row.tsx";
import { aloneInOrder, cloudPlace } from "../renderer/cloud/cloud-places.ts";
import type { CopyAct } from "../renderer/cloud/cloud-words.ts";
import { CopyReadout } from "../renderer/cloud/tucked-card.tsx";
import { DeckPlate } from "../renderer/deck/deck-plate.tsx";
import { CopyMenu } from "../renderer/projects/project-menu.tsx";
import { InboxButton, projectRows, ProjectRows } from "../renderer/projects/sidebar.tsx";
import type { Sessions } from "../renderer/sessions/use-sessions.ts";
import { rowLook, rowRing } from "../renderer/ui/row-look.ts";
import { Twin } from "../renderer/ui/twin.tsx";
import { TopRow } from "../renderer/window/top-row.tsx";
import type { CloudCopyView, WorkspaceRef } from "../shared/bridge-contract.ts";
import { deckCopyRef } from "../shared/deck.ts";
import { visibleText } from "../shared/visible-text.ts";
import { webFrame } from "./web-frame.ts";

export function WebSidebar({
  copies,
  selected,
  sessions,
  inboxCount,
  inboxShown,
  onSelect,
  onHome,
  onAct,
}: {
  copies: readonly CloudCopyView[];
  selected: WorkspaceRef | null;
  sessions: Sessions;
  inboxCount: number;
  inboxShown: boolean;
  onSelect: (ref: WorkspaceRef) => void;
  onHome: () => void;
  onAct: (copy: CloudCopyView, act: CopyAct, returnFocusTo: string) => void;
}) {
  const commands = useCommands();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const deck = copies.find(({ repository }) => repository === null);
  const listed = aloneInOrder(copies.filter(({ repository }) => repository !== null));
  const byId = new Map(listed.map((copy) => [copy.id, copy]));
  const rows = projectRows(listed.map(cloudPlace), new Set(byId.keys()));
  return (
    <>
      <TopRow
        frame={webFrame}
        left={0}
        right={0}
        pad={[10, 8]}
        testId="sidebar-top"
        className="h-11"
      >
        <button
          type="button"
          data-testid="web-home"
          aria-label="Show every cloud copy"
          onClick={onHome}
          className={`flex h-7 items-center gap-2 px-[6px] text-fg ${rowLook(false)} ${rowRing}`}
        >
          <Twin height={16} />
          <span className="font-display text-[16px] font-bold">satellite</span>
        </button>
        <span className="flex-1" />
        <CommandButton
          command="sidebar.toggle"
          variant="ghost"
          size="small"
          icon="sidebar"
          label="Hide the sidebar"
          tooltip="Hide the sidebar"
          expanded
          controls="web-sidebar"
          testId="sidebar-toggle"
        />
      </TopRow>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
        {deck !== undefined && (
          <DeckPlate
            tabs={sessions.agentsOf(deckCopyRef)}
            pixel={sessions.pixelFor(deck.id, "main")}
            shown={selected?.projectId === deck.id}
            onOpen={() => {
              onSelect(deckCopyRef);
            }}
            badge={false}
            lineEnd={<CopyReadout copy={deck} />}
            tucked={null}
          />
        )}
        <nav aria-label="Projects" className="flex flex-none flex-col">
          <div className="flex h-[26px] flex-none items-center justify-between pl-2 text-[11.5px] font-semibold text-dim">
            Projects
            {commands.get("project.add") !== undefined && (
              <CommandButton
                command="project.add"
                variant="ghost"
                size="small"
                icon="plus"
                label="Add a project"
                tooltip="Add a project"
                testId="add-project"
              />
            )}
          </div>
          {rows.length === 0 && (
            <p data-testid="no-projects" className="px-2 py-1 text-[13px] text-dim">
              No projects yet
            </p>
          )}
          {rows.map((row) => {
            const { id, name } = row.project;
            const copy = byId.get(id);
            return (
              <div
                key={id}
                data-testid={`${row.testId}-group`}
                className="flex flex-col gap-px border-t-2 border-transparent"
              >
                <ProjectRows
                  row={row}
                  folded={folded.has(id)}
                  onFold={(shut) => {
                    setFolded(
                      (current) =>
                        new Set([
                          ...[...current].filter((one) => one !== id),
                          ...(shut ? [id] : []),
                        ]),
                    );
                  }}
                  selected={selected}
                  onSelect={onSelect}
                  onArchive={() => undefined}
                  focus={false}
                  pixelFor={sessions.pixelFor}
                  pullRequestFor={() => null}
                  processesFor={() => 0}
                  workingSince={sessions.workingSince}
                  unopened={sessions.unopened}
                  tabsFor={sessions.agentsOf}
                  copy={copy}
                  cloning={false}
                  inCloud
                  badge={false}
                  onSwap={undefined}
                  menu={
                    copy !== undefined && (
                      <CopyMenu
                        name={visibleText(name)}
                        testId={row.testId}
                        copy={copy}
                        onCloudAct={(act) => {
                          onAct(copy, act, `menu-${row.testId}`);
                        }}
                      />
                    )
                  }
                />
              </div>
            );
          })}
        </nav>
      </div>
      <div className="mx-2 mb-2 flex flex-none items-center justify-end gap-[2px] border-t border-line pt-[6px]">
        {commands.get("project.add") !== undefined && (
          <CommandRow
            command="project.add"
            icon="plus"
            text="Add a project"
            testId="web-add-project"
            hint={false}
            className={`flex-1 ${rowLook(false)}`}
          />
        )}
        <InboxButton count={inboxCount} shown={inboxShown} />
        {commands.get("settings.show") !== undefined && (
          <CommandButton
            command="settings.show"
            variant="ghost"
            icon="settings"
            label="Open settings"
            tooltip="Open settings"
            testId="sidebar-settings"
          />
        )}
      </div>
    </>
  );
}

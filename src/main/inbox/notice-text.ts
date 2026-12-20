import { agentNames } from "../../shared/agent-names.ts";
import { deckName } from "../../shared/deck.ts";
import { noticeName } from "../../shared/notice-name.ts";
import type { Needing } from "./notices.ts";

export interface NoticeSubject {
  project: string;
  parent: string | null;
  workspace: string | null;
  deck?: true;
  cloud?: true;
}
export interface NoticeText {
  title: string;
  body: string;
}

const noticeParentLimit = 16;
const waitingNames = { ...agentNames, custom: "A custom agent" };

export function noticeText(
  subjects: readonly [NoticeSubject, ...NoticeSubject[]],
  waiting: number,
  reason: Needing["reason"] = "claude",
): NoticeText {
  if (subjects.length > 1 || waiting > 1) {
    return {
      title: `${String(Math.max(waiting, subjects.length))} workspaces need you`,
      body: "Open Satellite to answer them in Inbox.",
    };
  }
  const { workspace, parent, deck, cloud } = subjects[0];
  const where = cloud === true ? " in the cloud" : "";
  if (deck === true) {
    return {
      title: `${deckName} needs you`,
      body: `${waitingNames[reason === "pull-request" ? "claude" : reason]} is waiting for you in the ${deckName}${where}.`,
    };
  }
  const name = noticeName(subjects[0].project, workspace === null ? "A project" : "a project");
  const project =
    parent === null ? name : `${name} in ${noticeName(parent, "a folder", noticeParentLimit)}`;
  if (workspace === null) {
    return {
      title: `${project} needs you`,
      body:
        reason === "pull-request"
          ? "The pull request in the main workspace needs you."
          : `${waitingNames[reason]} is waiting for you in the main workspace${where}.`,
    };
  }
  return {
    title: `${noticeName(workspace, "A workspace")} needs you`,
    body:
      reason === "pull-request"
        ? `The pull request needs you in ${project}.`
        : `${waitingNames[reason]} is waiting for you in ${project}${where}.`,
  };
}

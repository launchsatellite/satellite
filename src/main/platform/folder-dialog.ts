import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { dialog, type BrowserWindow, type OpenDialogOptions } from "electron";
import { drivenByVerify } from "../window/verification.ts";

const folderOptions: OpenDialogOptions = {
  properties: ["openDirectory"],
  title: "Add a project",
  buttonLabel: "Add project",
};
const profileFolderOptions: OpenDialogOptions = {
  properties: ["openDirectory", "createDirectory"],
  title: "Choose a folder for this profile",
  buttonLabel: "Choose",
};
const cloneFolderOptions: OpenDialogOptions = {
  properties: ["openDirectory", "createDirectory"],
  title: "Choose where to clone",
  buttonLabel: "Clone here",
};
const imageOptions: OpenDialogOptions = {
  properties: ["openFile"],
  title: "Choose an icon",
  buttonLabel: "Choose",
  filters: [{ name: "PNG or JPEG", extensions: ["png", "jpg", "jpeg"] }],
};

async function verifyAnswer(file: string): Promise<string | undefined> {
  const answer = (await readFile(file, "utf8").catch(() => "")).trim();
  return answer === "" ? undefined : answer;
}

async function choose(
  window: BrowserWindow | undefined,
  options: OpenDialogOptions,
  answerVariable: string,
): Promise<string | undefined> {
  const answerFile = process.env[answerVariable];
  if (answerFile !== undefined && isAbsolute(answerFile) && drivenByVerify()) {
    return verifyAnswer(answerFile);
  }
  const result =
    window === undefined
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(window, options);
  return result.canceled ? undefined : result.filePaths[0];
}

export function chooseFolder(window: BrowserWindow | undefined): Promise<string | undefined> {
  return choose(window, folderOptions, "SATELLITE_VERIFY_FOLDER_DIALOG");
}

export function chooseProfileFolder(
  window: BrowserWindow | undefined,
): Promise<string | undefined> {
  return choose(window, profileFolderOptions, "SATELLITE_VERIFY_PROFILE_DIALOG");
}

export function chooseCloneFolder(window: BrowserWindow | undefined): Promise<string | undefined> {
  return choose(window, cloneFolderOptions, "SATELLITE_VERIFY_FOLDER_DIALOG");
}

export function chooseImage(window: BrowserWindow | undefined): Promise<string | undefined> {
  return choose(window, imageOptions, "SATELLITE_VERIFY_IMAGE_DIALOG");
}

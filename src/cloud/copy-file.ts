import { readImageHeader } from "../main/files/image-size.ts";
import {
  changesLimits,
  filesLimits,
  type BridgeResponse,
  type FileRead,
} from "../shared/bridge-contract.ts";
import { lineCount } from "../shared/line-count.ts";

const headChars = 87_380;

function isLong(text: string): boolean {
  return lineCount(text) > changesLimits.sideLines;
}

export function viewableFile(read: FileRead): FileRead {
  if (read.kind === "text" && isLong(read.text)) return { kind: "large", stamp: read.stamp };
  if (read.kind !== "image") return read;
  const header = readImageHeader(Buffer.from(read.data.slice(0, headChars), "base64"));
  if (header?.type !== read.type) return { kind: "binary", stamp: read.stamp };
  const isWide = header.width * header.height > filesLimits.imagePixels;
  return isWide ? { kind: "large", stamp: read.stamp } : read;
}

export function viewableDiff(read: BridgeResponse<"changes.file">): BridgeResponse<"changes.file"> {
  const isOver = read.kind === "text" && (isLong(read.original) || isLong(read.modified));
  return isOver ? { kind: "large" } : read;
}

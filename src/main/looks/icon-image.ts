import { nativeImage } from "electron";
import { looksLimits } from "../../shared/bridge-contract.ts";
import { middleSquare } from "./project-icons.ts";

export function cutWithElectron(bytes: Buffer): Buffer | undefined {
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return undefined;
  const { width, height } = image.getSize();
  const square = image.crop(middleSquare(width, height));
  const side = looksLimits.iconSide;
  const icon = square.resize({ width: side, height: side, quality: "best" });
  return icon.isEmpty() ? undefined : icon.toPNG();
}

export function shrinkWithElectron(side: number): (bytes: Buffer) => Buffer | undefined {
  return (bytes) => {
    const image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return undefined;
    const icon = image.resize({ width: side, height: side, quality: "best" });
    return icon.isEmpty() ? undefined : icon.toPNG();
  };
}

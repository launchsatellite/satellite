import type { BridgeErrorCode } from "./bridge-contract.ts";

export class BridgeFailure extends Error {
  readonly code: BridgeErrorCode;

  constructor(code: BridgeErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

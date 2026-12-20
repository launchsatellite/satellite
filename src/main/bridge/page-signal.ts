import type { BridgeOwner } from "./registry.ts";

const signals = new WeakMap<BridgeOwner, AbortSignal>();

export function pageSignal(owner: BridgeOwner): AbortSignal {
  const known = signals.get(owner);
  if (known !== undefined) return known;
  const gone = new AbortController();
  signals.set(owner, gone.signal);
  owner.onGone(() => {
    gone.abort();
  });
  return gone.signal;
}

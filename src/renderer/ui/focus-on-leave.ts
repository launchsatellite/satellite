export function focusOnLeave(target: () => HTMLElement | null) {
  return (node: HTMLElement | null) => {
    if (node === null) return undefined;
    return () => {
      if (!node.contains(document.activeElement)) return;
      queueMicrotask(() => {
        const focused = document.activeElement;
        if (focused === null || focused === document.body) target()?.focus();
      });
    };
  };
}

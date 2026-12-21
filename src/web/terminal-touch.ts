const slopPx = 8;
const legacyWheelPerPx = 2.4;

function forgetLinks(screen: Element, { clientX, clientY }: Touch): void {
  const { top, height } = screen.getBoundingClientRect();
  const isUpper = clientY < top + height / 2;
  const elsewhere = { clientX, clientY: top + height * (isUpper ? 0.75 : 0.25) };
  screen.dispatchEvent(new MouseEvent("mousemove", { ...elsewhere, bubbles: true }));
}

export function followTerminalTouches(page: Document): void {
  let last: number | null = null;
  let isScrolling = false;
  page.addEventListener(
    "touchstart",
    ({ touches, target }) => {
      const [touch] = touches;
      const terminal = target instanceof Element ? target.closest(".xterm") : null;
      const screen = terminal?.querySelector(".xterm-screen") ?? null;
      isScrolling = false;
      last = null;
      if (screen === null || touch === undefined || touches.length !== 1) return;
      last = touch.clientY;
      if (terminal?.classList.contains("enable-mouse-events") === false) forgetLinks(screen, touch);
    },
    { passive: true },
  );
  page.addEventListener(
    "touchmove",
    (event) => {
      const [touch] = event.touches;
      if (last === null || touch === undefined || event.touches.length !== 1) return;
      const { clientX, clientY } = touch;
      const deltaY = last - clientY;
      if (!isScrolling && Math.abs(deltaY) < slopPx) return;
      isScrolling = true;
      last = clientY;
      if (event.cancelable) event.preventDefault();
      const place = { clientX, clientY, bubbles: true, cancelable: true };
      const wheel = new WheelEvent("wheel", { deltaY, ...place });
      Object.defineProperty(wheel, "wheelDeltaY", { value: -deltaY * legacyWheelPerPx });
      event.target?.dispatchEvent(wheel);
    },
    { passive: false },
  );
}

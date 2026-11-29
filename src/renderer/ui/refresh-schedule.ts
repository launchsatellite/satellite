export interface ScheduleAnswer {
  files: boolean;
  key: string;
}
interface ScheduleHooks {
  read(): Promise<ScheduleAnswer>;
  visible(): boolean;
  focused?: () => boolean;
  watched?: () => boolean;
  now(): number;
  after(ms: number, run: () => void): () => void;
}
interface Schedule {
  start: () => void;
  stop: () => void;
  refresh: () => void;
  nudge: () => void;
  calm: () => void;
  hide: () => void;
}

export interface Pace {
  firstMs: number;
  maxMs: number;
  factor: number;
}

const defaultPace: Pace = { firstMs: 2000, maxMs: 30_000, factor: 4 };
const unfocusedMaxMs = 120_000;
const watchedMaxMs = 120_000;
const watchedUnfocusedMaxMs = 300_000;

export function pollDelay(elapsedMs: number, steps: number, pace: Pace = defaultPace): number {
  const backoff = pace.firstMs * 2 ** steps;
  return Math.min(pace.maxMs, Math.max(backoff, pace.factor * elapsedMs));
}

export function nextSteps(steps: number, answeredFiles: boolean, changed: boolean): number {
  return answeredFiles && changed ? 0 : steps + 1;
}

function idleMaxMs(pace: Pace, hooks: ScheduleHooks): number {
  const away = hooks.focused?.() === false;
  if (hooks.watched?.() === true) return away ? watchedUnfocusedMaxMs : watchedMaxMs;
  return away ? unfocusedMaxMs : pace.maxMs;
}

export function createSchedule(hooks: ScheduleHooks, pace: Pace = defaultPace): Schedule {
  let stopped = false;
  let running = false;
  let again = false;
  let steps = 0;
  let last = "";
  let lastTook = 0;
  let lastEnded = Number.NEGATIVE_INFINITY;
  let cancel: (() => void) | undefined;
  let due = Number.POSITIVE_INFINITY;
  const clear = () => {
    cancel?.();
    cancel = undefined;
    due = Number.POSITIVE_INFINITY;
  };
  const askIn = (ms: number) => {
    clear();
    due = hooks.now() + ms;
    cancel = hooks.after(ms, ask);
  };
  const askSooner = (leastMs: number) => {
    const owed = pace.factor * lastTook - (hooks.now() - lastEnded);
    const wait = Math.max(leastMs, owed);
    if (hooks.now() + wait < due) askIn(wait);
  };
  const ask = () => {
    clear();
    if (stopped || !hooks.visible()) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    const began = hooks.now();
    void hooks.read().then((answer) => {
      running = false;
      lastEnded = hooks.now();
      lastTook = lastEnded - began;
      if (stopped) return;
      steps = nextSteps(steps, answer.files, answer.key !== last);
      last = answer.key;
      if (again) {
        again = false;
        ask();
      } else if (hooks.visible()) {
        const idle = { ...pace, maxMs: idleMaxMs(pace, hooks) };
        askIn(pollDelay(hooks.now() - began, steps, idle));
      }
    });
  };
  return {
    start: ask,
    stop: () => {
      stopped = true;
      clear();
    },
    refresh: () => {
      steps = -1;
      ask();
    },
    nudge: () => {
      steps = -1;
      if (stopped || running || !hooks.visible()) return;
      askSooner(0);
    },
    calm: () => {
      steps = -1;
      if (cancel !== undefined) askSooner(pace.firstMs);
    },
    hide: clear,
  };
}

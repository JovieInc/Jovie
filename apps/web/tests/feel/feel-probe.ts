/**
 * Feel probe: what a person feels while they use a surface, not how fast it
 * loaded. Installed in the page, it records every interaction the browser
 * times (Event Timing, threshold 16 ms instead of the default 104 ms that hid
 * short keystroke jank), long animation frames, layout shifts including the
 * ones that land within 500 ms of input (CLS ignores those, so a composer that
 * jumps on the first keystroke never shows up in CLS), rAF frame gaps, and the
 * geometry of the elements a scenario says must hold still.
 *
 * Everything in `installFeelProbe` runs in the browser, so it must stay
 * self-contained: Playwright serializes the function source.
 */

export interface FeelInteraction {
  readonly interactionId: number;
  readonly name: string;
  readonly startMs: number;
  /** Input delay + processing + presentation delay, as INP measures it. */
  readonly latencyMs: number;
  readonly inputDelayMs: number;
  readonly processingMs: number;
  readonly presentationMs: number;
  readonly target: string;
}

export interface FeelLayoutShift {
  readonly startMs: number;
  readonly value: number;
  readonly hadRecentInput: boolean;
  readonly sources: readonly string[];
}

export interface FeelGeometryEvent {
  readonly selector: string;
  readonly kind: 'move' | 'resize' | 'flicker' | 'appear' | 'disappear';
  readonly atMs: number;
  readonly deltaPx: number;
}

export interface FeelLongFrame {
  readonly startMs: number;
  readonly durationMs: number;
  readonly blockingMs: number;
  readonly scripts: readonly string[];
}

export interface FeelWindowSnapshot {
  readonly label: string;
  readonly durationMs: number;
  readonly eventTimingSupported: boolean;
  readonly loafSupported: boolean;
  readonly interactions: readonly FeelInteraction[];
  readonly layoutShifts: readonly FeelLayoutShift[];
  readonly longFrames: readonly FeelLongFrame[];
  readonly frameGapsMs: readonly number[];
  readonly geometry: readonly FeelGeometryEvent[];
}

export interface FeelProbeApi {
  begin(label: string, watch: readonly string[]): void;
  end(): FeelWindowSnapshot;
}

declare global {
  interface Window {
    __jovieFeel?: FeelProbeApi;
  }
}

/** Runs in the page (addInitScript). Self-contained by construction. */
export function installFeelProbe() {
  if (window.__jovieFeel) return;

  const describe = (node: Node | null | undefined): string => {
    const element =
      node instanceof Element ? node : (node?.parentElement ?? null);
    if (!element) return '';
    const testId = element
      .closest('[data-testid]')
      ?.getAttribute('data-testid');
    const tag = element.tagName.toLowerCase();
    const label = element.getAttribute('aria-label');
    return [
      testId ? `[data-testid=${testId}]` : '',
      tag,
      label ? `"${label}"` : '',
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 120);
  };

  type RawEvent = PerformanceEntry & {
    interactionId?: number;
    processingStart: number;
    processingEnd: number;
    target?: Node | null;
  };
  type RawLoaf = PerformanceEntry & {
    blockingDuration?: number;
    scripts?: { sourceURL?: string; invoker?: string; duration?: number }[];
  };
  type RawShift = PerformanceEntry & {
    value: number;
    hadRecentInput: boolean;
    sources?: {
      node?: Node | null;
      previousRect?: DOMRectReadOnly;
      currentRect?: DOMRectReadOnly;
    }[];
  };

  let windowStart = 0;
  let label = '';
  let active = false;
  let events: RawEvent[] = [];
  let loafs: RawLoaf[] = [];
  let shifts: RawShift[] = [];
  let frames: number[] = [];
  let geometry: {
    selector: string;
    kind: 'move' | 'resize' | 'flicker' | 'appear' | 'disappear';
    atMs: number;
    deltaPx: number;
  }[] = [];
  let watch: string[] = [];
  let rafId = 0;
  let eventTimingSupported = false;
  let loafSupported = false;

  const observe = (
    type: string,
    sink: (entries: PerformanceEntryList) => void,
    extra: Record<string, unknown> = {}
  ) => {
    try {
      const observer = new PerformanceObserver(list => {
        if (active) sink(list.getEntries());
      });
      observer.observe({
        type,
        buffered: false,
        ...extra,
      } as PerformanceObserverInit);
      return true;
    } catch {
      return false;
    }
  };

  eventTimingSupported = observe(
    'event',
    entries => events.push(...(entries as RawEvent[])),
    { durationThreshold: 16 }
  );
  loafSupported = observe('long-animation-frame', entries =>
    loafs.push(...(entries as RawLoaf[]))
  );
  observe('layout-shift', entries => shifts.push(...(entries as RawShift[])));

  type Box = { x: number; y: number; w: number; h: number } | null;
  const lastBoxes = new Map<string, Box[]>();
  const readBox = (selector: string): Box => {
    const element = document.querySelector(selector);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  };
  const sameBox = (a: Box, b: Box) =>
    a === b ||
    (!!a &&
      !!b &&
      Math.abs(a.x - b.x) < 1 &&
      Math.abs(a.y - b.y) < 1 &&
      Math.abs(a.w - b.w) < 1 &&
      Math.abs(a.h - b.h) < 1);

  const tick = (now: number) => {
    if (!active) return;
    frames.push(now);
    const atMs = now - windowStart;
    for (const selector of watch) {
      const history = lastBoxes.get(selector) ?? [];
      const box = readBox(selector);
      const previous = history.at(-1);
      if (previous !== undefined && !sameBox(previous, box)) {
        if (!previous && box) {
          geometry.push({ selector, kind: 'appear', atMs, deltaPx: 0 });
        } else if (previous && !box) {
          geometry.push({ selector, kind: 'disappear', atMs, deltaPx: 0 });
        } else if (previous && box) {
          // A box that returns to where it was within four frames flickered.
          const flicker = history
            .slice(-5, -1)
            .some(earlier => sameBox(earlier, box));
          const moved = Math.hypot(box.x - previous.x, box.y - previous.y);
          const resized = Math.hypot(box.w - previous.w, box.h - previous.h);
          geometry.push({
            selector,
            kind: flicker ? 'flicker' : moved >= resized ? 'move' : 'resize',
            atMs,
            deltaPx: Math.round(Math.max(moved, resized) * 10) / 10,
          });
        }
      }
      history.push(box);
      if (history.length > 6) history.shift();
      lastBoxes.set(selector, history);
    }
    rafId = requestAnimationFrame(tick);
  };

  window.__jovieFeel = {
    begin(nextLabel, nextWatch) {
      if (active) cancelAnimationFrame(rafId);
      label = nextLabel;
      watch = [...nextWatch];
      events = [];
      loafs = [];
      shifts = [];
      frames = [];
      geometry = [];
      lastBoxes.clear();
      for (const selector of watch)
        lastBoxes.set(selector, [readBox(selector)]);
      windowStart = performance.now();
      active = true;
      rafId = requestAnimationFrame(tick);
    },
    end() {
      active = false;
      cancelAnimationFrame(rafId);
      const end = performance.now();
      const inWindow = (entry: PerformanceEntry) =>
        entry.startTime >= windowStart && entry.startTime <= end;

      // One interaction can emit keydown, keypress and keyup; INP takes the
      // slowest entry of each interactionId.
      const byInteraction = new Map<number, RawEvent>();
      for (const entry of events) {
        if (!inWindow(entry) || !entry.interactionId) continue;
        const current = byInteraction.get(entry.interactionId);
        if (!current || entry.duration > current.duration)
          byInteraction.set(entry.interactionId, entry);
      }
      const interactions = [...byInteraction.values()]
        .sort((a, b) => a.startTime - b.startTime)
        .map(entry => ({
          interactionId: entry.interactionId ?? 0,
          name: entry.name,
          startMs: Math.round(entry.startTime - windowStart),
          latencyMs: Math.round(entry.duration),
          inputDelayMs: Math.round(entry.processingStart - entry.startTime),
          processingMs: Math.round(entry.processingEnd - entry.processingStart),
          presentationMs: Math.max(
            0,
            Math.round(entry.startTime + entry.duration - entry.processingEnd)
          ),
          target: describe(entry.target),
        }));

      const gaps: number[] = [];
      for (let index = 1; index < frames.length; index += 1)
        gaps.push(Math.round((frames[index] - frames[index - 1]) * 10) / 10);

      return {
        label,
        durationMs: Math.round(end - windowStart),
        eventTimingSupported,
        loafSupported,
        interactions,
        layoutShifts: shifts.filter(inWindow).map(entry => ({
          startMs: Math.round(entry.startTime - windowStart),
          value: Math.round(entry.value * 10000) / 10000,
          hadRecentInput: entry.hadRecentInput,
          // Removed nodes come back null; their rects still say what moved.
          sources: (entry.sources ?? []).map(source => {
            const name = describe(source.node);
            if (name) return name;
            const rect = (box?: DOMRectReadOnly) =>
              box
                ? `${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}x${Math.round(box.height)}`
                : '-';
            return `(removed) ${rect(source.previousRect)} -> ${rect(source.currentRect)}`;
          }),
        })),
        longFrames: loafs.filter(inWindow).map(entry => ({
          startMs: Math.round(entry.startTime - windowStart),
          durationMs: Math.round(entry.duration),
          blockingMs: Math.round(entry.blockingDuration ?? 0),
          scripts: (entry.scripts ?? [])
            .slice()
            .sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))
            .slice(0, 3)
            .map(script =>
              `${script.invoker ?? ''} ${script.sourceURL?.split('/').pop() ?? ''}`.trim()
            ),
        })),
        frameGapsMs: gaps,
        geometry,
      };
    },
  };
}

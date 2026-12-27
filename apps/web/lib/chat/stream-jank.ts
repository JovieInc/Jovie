import { isDesktopShellUserAgent } from '@/lib/desktop/desktop-marketing-guard';
import { recordUxLatency } from '@/lib/monitoring/interaction-latency';
import { postJsonBeacon } from '@/lib/tracking/json-beacon';

export function startChatLatency(clientTurnId: string) {
  const startedAt = performance.now();
  let token = false;
  let headers = false;
  let stream: ReturnType<typeof observeStream>;
  return {
    clientTurnId,
    headers(previousIds: ReadonlySet<string>) {
      if (headers) return;
      headers = true;
      recordUxLatency('chat_send_round_trip', performance.now() - startedAt);
      stream = observeStream(
        startedAt,
        sample => {
          postJsonBeacon('/api/analytics/navigation', {
            chat_surface: isDesktopShellUserAgent(navigator.userAgent)
              ? 'mac'
              : 'web',
            ...sample,
          });
        },
        previousIds
      );
    },
    firstToken() {
      if (token) return;
      token = true;
      recordUxLatency('chat_first_token', performance.now() - startedAt);
    },
    cancel() {
      stream?.cancel();
    },
    finish() {
      stream?.finish();
    },
  };
}

// The SDK throttle and the browser fixture must exercise the same cadence.
export const CHAT_STREAM_THROTTLE_MS = 50;

export interface StreamSample {
  first_word_ms: number | null;
  finished_ms: number;
  layout_shift: number | null;
  longest_frame_ms: number;
}

/** Start at response headers, on the existing Send clock. Never retain text. */
export function observeStream(
  startedAt: number,
  emit: (sample: StreamSample) => void,
  previousIds?: ReadonlySet<string>
) {
  if (typeof requestAnimationFrame !== 'function') return;
  let shift: number | null = null;
  let first: number | null = null;
  let longest = 0;
  let previous = performance.now();
  let finishing = false;
  let lastPaint = false;
  let observer: PerformanceObserver | undefined;
  function collect(entries: PerformanceEntry[]) {
    for (const entry of entries) {
      const value = (entry as PerformanceEntry & { value: number }).value;
      shift = (shift ?? 0) + value;
    }
  }
  if (
    globalThis.PerformanceObserver?.supportedEntryTypes?.includes(
      'layout-shift'
    )
  ) {
    observer = new PerformanceObserver(list => collect(list.getEntries()));
    observer.observe({ type: 'layout-shift' });
    shift = 0;
  }
  let frame = requestAnimationFrame(tick);
  function cancel() {
    cancelAnimationFrame(frame);
    observer?.disconnect();
  }
  function tick() {
    const now = performance.now();
    longest = Math.max(longest, now - previous);
    previous = now;
    if (lastPaint) {
      if (observer) collect(observer.takeRecords());
      cancel();
      emit({
        first_word_ms: first,
        finished_ms: now - startedAt,
        layout_shift: shift,
        longest_frame_ms: longest,
      });
      return;
    }
    // Only the newest row can belong to this turn. Reasoning, tool UI and
    // the typing indicator are not a painted answer.
    if (first === null) {
      const rows = document.querySelectorAll(
        '[data-testid="chat-message-scroll"] [data-role][data-message-id]'
      );
      const row = rows.item(rows.length - 1);
      const reply =
        row?.getAttribute('data-role') === 'assistant' &&
        !previousIds?.has(row.getAttribute('data-message-id') ?? '') &&
        row.querySelector<HTMLElement>('[data-testid="chat-message-reply"]');
      if (reply && reply.innerText?.trim() && reply.getClientRects().length) {
        first = now - startedAt;
      }
    }
    lastPaint = finishing;
    frame = requestAnimationFrame(tick);
  }
  return {
    cancel,
    finish() {
      finishing = true;
    },
  };
}

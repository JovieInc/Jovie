/**
 * The now-playing flip (S5), as pure decisions plus the one async step it
 * needs. No React here: the hook and the mark just run what these decide.
 *
 * The flip plays once per user-started track. Auto-advance never bumps
 * `userStartSeq`, so it never plays. It is skipped (the O simply becomes the
 * play glyph) when the art cannot be decoded in time, the window is hidden,
 * the sidebar is not the transport, or the play came from the keyboard.
 */

/** The art is shown this long between the two turns. */
export const FLIP_HOLD_MS = 1600;
/** Decoding slower than this skips the flip (plan §2). */
export const FLIP_DECODE_BUDGET_MS = 300;
/** Used only when the stylesheet's duration token cannot be read (SSR, tests). */
const SLOWER_FALLBACK_MS = 350;

export type FlipPhase = 'rest' | 'art' | 'return';
export type FlipMode = 'flip' | 'fade';

export interface FlipRequest {
  /** The store's `userStartSeq` now. */
  readonly seq: number;
  /** The last seq this shell already answered (played or skipped). */
  readonly handledSeq: number;
  readonly artworkUrl: string | null;
  /** The sidebar O is the transport (not inert behind the full player). */
  readonly sidebarActive: boolean;
  readonly hidden: boolean;
  readonly keyboard: boolean;
}

/** Does this change of state ask for a flip at all (before the art decodes)? */
export function wantsFlip(req: FlipRequest): boolean {
  return (
    req.seq > req.handledSeq &&
    Boolean(req.artworkUrl) &&
    req.sidebarActive &&
    !req.hidden &&
    !req.keyboard
  );
}

export function flipMode(reducedMotion: boolean): FlipMode {
  return reducedMotion ? 'fade' : 'flip';
}

export type ArtDecoder = (url: string) => Promise<boolean>;

/**
 * Resolves true only when the image decodes within the budget. A failure, a
 * missing `decode()` or a slow decode all resolve false: the flip is skipped.
 */
export function decodeArt(
  url: string,
  budgetMs: number = FLIP_DECODE_BUDGET_MS
): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(false);
  return new Promise<boolean>(resolve => {
    const timer = setTimeout(() => resolve(false), budgetMs);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok);
    };
    try {
      const img = new Image();
      img.src = url;
      if (typeof img.decode !== 'function') {
        done(false);
        return;
      }
      img.decode().then(
        () => done(true),
        () => done(false)
      );
    } catch {
      done(false);
    }
  });
}

/** How long one turn takes: the `--duration-slower` token, 0 under reduced motion. */
export function flipTurnMs(): number {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function')
    return SLOWER_FALLBACK_MS;
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--duration-slower')
    .trim();
  const m = /^([\d.]+)(ms|s)$/.exec(raw);
  if (!m) return SLOWER_FALLBACK_MS;
  return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
}

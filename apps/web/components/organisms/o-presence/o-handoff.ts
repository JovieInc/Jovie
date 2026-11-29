/**
 * The mini ↔ full handoff (S6 ↔ S7), as plain DOM work with no React.
 *
 * At rest the mark lives in its anchor. A move reads both rects once, mounts a
 * ghost in a fixed overlay at the source, hides the source and runs one Web
 * Animation to the destination, then shows the destination and removes the
 * ghost. Only `transform` and `opacity` animate. The ghost is a decorative
 * clone of the O's mark (never a control), so there is one live transport the
 * whole time. A move is interrupted from the ghost's live rect, and anything
 * that cannot be measured simply snaps.
 */

export type HandoffDirection = 'open' | 'close';

export const HANDOFF_ANCHOR_ATTR = 'data-o-handoff-anchor';
export const HANDOFF_HIDDEN_ATTR = 'data-o-handoff-hidden';
export const HANDOFF_GHOST_ATTR = 'data-o-handoff-ghost';
const OVERLAY_ATTR = 'data-o-handoff-overlay';

/** Used only when a duration token cannot be read (SSR, tests). */
const FALLBACK_MS: Record<HandoffDirection, number> = {
  open: 420,
  close: 250,
};
const FALLBACK_EASING = 'cubic-bezier(0.65, 0, 0.35, 1)';
const DURATION_TOKEN: Record<HandoffDirection, string> = {
  open: '--duration-cinematic',
  close: '--duration-slow',
};

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const toBox = (rect: DOMRect): Box => ({
  left: rect.left,
  top: rect.top,
  width: rect.width,
  height: rect.height,
});
const usable = (box: Box) => box.width > 0 && box.height > 0;

function anchorOf(surface: string, kind: 'mini' | 'full'): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-shell-audio-surface="${surface}"] [${HANDOFF_ANCHOR_ATTR}="${kind}"]`
  );
}

function tokenMs(token: string): number | null {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim();
  const m = /^([\d.]+)(ms|s)$/.exec(raw);
  return m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : null;
}

/** Duration token for the move; 0 under reduced motion tokens, so it snaps. */
export function handoffMs(direction: HandoffDirection): number {
  return tokenMs(DURATION_TOKEN[direction]) ?? FALLBACK_MS[direction];
}

function easing(): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--ease-in-out')
    .trim();
  return raw || FALLBACK_EASING;
}

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Dock content sits `translateY(12px)` until it settles; aim at where it ends. */
function settleOffsetY(el: HTMLElement): number {
  const content = el.closest<HTMLElement>(
    '[data-testid="shell-audio-dock-content"]'
  );
  if (!content) return 0;
  const m = /^matrix\(([^)]+)\)$/.exec(getComputedStyle(content).transform);
  const ty = m ? Number(m[1].split(',')[5]) : 0;
  return Number.isFinite(ty) ? ty : 0;
}

interface Pending {
  readonly direction: HandoffDirection;
  readonly from: Box;
  readonly mark: HTMLElement;
}

interface Active {
  readonly ghost: HTMLElement;
  readonly animation: Animation | null;
  readonly hidden: HTMLElement[];
}

export interface OHandoff {
  /** Call just before the chrome state changes, while the old layout is live. */
  capture(direction: HandoffDirection, options: { keyboard: boolean }): void;
  /** Call right after the new layout committed, before paint. */
  commit(): void;
  /** Stop any move and put everything back at rest. */
  cancel(): void;
}

export function createOHandoff(): OHandoff {
  let pending: Pending | null = null;
  let active: Active | null = null;
  let overlay: HTMLElement | null = null;

  const mount = () => {
    if (overlay?.isConnected) return overlay;
    overlay = document.createElement('div');
    overlay.setAttribute(OVERLAY_ATTR, '');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.className = 'pointer-events-none z-popover';
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
    });
    document.body.appendChild(overlay);
    return overlay;
  };

  const settle = () => {
    if (!active) return;
    const { ghost, animation, hidden } = active;
    active = null;
    animation?.cancel();
    ghost.remove();
    for (const el of hidden) el.removeAttribute(HANDOFF_HIDDEN_ATTR);
    if (overlay && overlay.childElementCount === 0) {
      overlay.remove();
      overlay = null;
    }
  };

  return {
    capture(direction, { keyboard }) {
      pending = null;
      // An interrupt starts from the ghost's live rect, so nothing jumps.
      const live = active?.ghost.getBoundingClientRect();
      const liveBox = live ? toBox(live) : null;
      const liveMark = active?.ghost.firstElementChild as HTMLElement | null;
      settle();
      if (keyboard || document.hidden) return;
      const sourceEl = anchorOf(
        direction === 'open' ? 'sidebar-compact' : 'persistent-expanded',
        direction === 'open' ? 'mini' : 'full'
      );
      const mark =
        liveMark?.cloneNode(true) ??
        anchorOf('sidebar-compact', 'mini')?.firstElementChild?.cloneNode(true);
      if (!mark) return;
      const from =
        liveBox ?? (sourceEl ? toBox(sourceEl.getBoundingClientRect()) : null);
      if (!from || !usable(from)) return;
      pending = { direction, from, mark: mark as HTMLElement };
    },

    commit() {
      const move = pending;
      pending = null;
      if (!move) return;
      const destEl = anchorOf(
        move.direction === 'open' ? 'persistent-expanded' : 'sidebar-compact',
        move.direction === 'open' ? 'full' : 'mini'
      );
      const sourceEl = anchorOf(
        move.direction === 'open' ? 'sidebar-compact' : 'persistent-expanded',
        move.direction === 'open' ? 'mini' : 'full'
      );
      if (!destEl || typeof destEl.animate !== 'function') return;
      const rect = toBox(destEl.getBoundingClientRect());
      const to: Box = { ...rect, top: rect.top - settleOffsetY(destEl) };
      const ms = handoffMs(move.direction);
      if (!usable(to) || ms <= 0) return;

      const fade = prefersReducedMotion();
      const ghost = document.createElement('div');
      ghost.setAttribute(HANDOFF_GHOST_ATTR, '');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.setAttribute('inert', '');
      ghost.appendChild(move.mark);
      Object.assign(ghost.style, {
        position: 'absolute',
        top: '0',
        left: '0',
        width: `${move.from.width}px`,
        height: `${move.from.height}px`,
        transformOrigin: '0 0',
        willChange: fade ? 'opacity' : 'transform',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transform: `translate(${move.from.left}px, ${move.from.top}px) scale(1, 1)`,
      });
      mount().appendChild(ghost);

      const hidden = [sourceEl, destEl].filter(
        (el): el is HTMLElement => el !== null
      );
      for (const el of hidden) el.setAttribute(HANDOFF_HIDDEN_ATTR, 'true');

      const keyframes: Keyframe[] = fade
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            {
              transform: `translate(${move.from.left}px, ${move.from.top}px) scale(1, 1)`,
            },
            {
              transform: `translate(${to.left}px, ${to.top}px) scale(${to.width / move.from.width}, ${to.height / move.from.height})`,
            },
          ];
      const animation = ghost.animate(keyframes, {
        duration: ms,
        easing: easing(),
        fill: 'forwards',
      });
      active = { ghost, animation, hidden };
      animation.onfinish = () => {
        if (active?.animation === animation) settle();
      };
    },

    cancel() {
      pending = null;
      settle();
    },
  };
}

'use client';

import { useEffect, useRef } from 'react';
import { DemoReleasesExperience } from '@/components/features/demo/DemoReleasesExperience';
import {
  HERO_SHELL_INITIAL_RELEASE_ID,
  HERO_SHELL_RELEASES,
} from '@/components/features/demo/hero-shell-releases';

// The capture is a picture of the product: hide every dev and app overlay
// (Next dev badge, dev toolbar, cookie consent, What's new dock card) and make
// row internals (title popover, play button, links, actions) unreachable so
// only row hover moves anything.
const CAPTURE_CSS = `
nextjs-portal,
[data-testid='dev-toolbar'],
[data-testid='cookie-banner'],
[data-dock-slot],
[data-dock-card] { display: none !important; }
[data-hero-capture] [data-shell-release-row] :is(a, button),
[data-hero-capture] [data-testid='shell-release-row-actions'] { pointer-events: none !important; }
[data-hero-capture] [data-shell-release-row] [data-testid='shell-release-row-actions'],
[data-hero-capture] [data-shell-release-row] button[data-testid^='shell-release-play-'] { visibility: hidden !important; }
[data-hero-capture] :is([class*='h-svh'], [class*='h-dvh'], [class*='h-screen']) { height: 100% !important; }
[data-hero-capture] :is([class*='min-h-svh'], [class*='min-h-dvh'], [class*='min-h-screen']) { min-height: 0 !important; }
@media (prefers-reduced-motion: reduce) {
  [data-hero-capture] *, [data-hero-capture] *::before, [data-hero-capture] *::after {
    animation: none !important; transition: none !important; scroll-behavior: auto !important;
  }
}
`;

function rowFor(releaseId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-shell-release-row][data-release-id="${releaseId}"]`
  );
}

export function resolveInitialReleaseId(hoverSlug?: string): string {
  const match = hoverSlug
    ? HERO_SHELL_RELEASES.find(r => r.slug === hoverSlug)
    : undefined;
  return match?.id ?? HERO_SHELL_INITIAL_RELEASE_ID;
}

export function HeroShellCapture({
  width,
  height,
  hoverSlug,
}: {
  readonly width?: number;
  readonly height?: number;
  readonly hoverSlug?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<string | null>(null);
  /** The release the rail should show: the seed, then whatever is hovered. */
  const wantedRef = useRef<string | null>(null);
  const ownClickRef = useRef(false);

  /** Opens the release's rail through the row's own selection handler. */
  function select(releaseId: string) {
    if (selectedRef.current === releaseId) return;
    const row = rowFor(releaseId);
    if (!row) return;
    selectedRef.current = releaseId;
    ownClickRef.current = true;
    try {
      row.click();
    } finally {
      ownClickRef.current = false;
    }
  }

  // Seed the rail once the rows exist.
  useEffect(() => {
    wantedRef.current = resolveInitialReleaseId(hoverSlug);
    // Rows render from SSR HTML before React hydrates, and a click on
    // un-hydrated markup is lost: keep clicking until the row reports selected.
    let tries = 0;
    const timer = window.setInterval(() => {
      const target = wantedRef.current;
      if (!target) return;
      const row = rowFor(target);
      tries += 1;
      if (row?.getAttribute('data-selected') === 'true' || tries > 80) {
        window.clearInterval(timer);
        selectedRef.current = target;
        return;
      }
      if (row) {
        selectedRef.current = null;
        select(target);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [hoverSlug]);

  // Drop rows that do not fully fit the pinned height. Type is never shrunk.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const fit = () => {
      const list = root.querySelector<HTMLElement>('ul[aria-label="Releases"]');
      const scroller = list?.parentElement;
      if (!list || !scroller) return;
      const rows = [
        ...list.querySelectorAll<HTMLElement>('[data-shell-release-row]'),
      ];
      for (const row of rows) row.style.display = '';
      const limit = scroller.getBoundingClientRect().bottom;
      let dropping = false;
      for (const row of rows) {
        if (!dropping && row.getBoundingClientRect().bottom > limit) {
          dropping = true;
        }
        if (dropping) row.style.display = 'none';
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    const mutations = new MutationObserver(fit);
    mutations.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, []);

  // Native listeners: hover (pointer or keyboard focus) selects; every real
  // click or Enter/Space is swallowed before React's root handlers see it.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const hoverTarget = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return;
      const id = target
        .closest<HTMLElement>('[data-shell-release-row]')
        ?.getAttribute('data-release-id');
      if (!id) return;
      wantedRef.current = id;
      select(id);
    };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') hoverTarget(event.target);
    };
    const onFocus = (event: FocusEvent) => hoverTarget(event.target);
    const inert = (event: Event) => {
      if (ownClickRef.current) return;
      if (
        event instanceof KeyboardEvent &&
        event.key !== 'Enter' &&
        event.key !== ' '
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    const swallowed = [
      'click',
      'auxclick',
      'dblclick',
      'contextmenu',
      'keydown',
    ];
    root.addEventListener('pointerover', onOver);
    root.addEventListener('focusin', onFocus);
    for (const type of swallowed) root.addEventListener(type, inert, true);
    return () => {
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('focusin', onFocus);
      for (const type of swallowed) root.removeEventListener(type, inert, true);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      data-hero-capture=''
      data-testid='hero-shell-capture'
      className='relative overflow-hidden'
      // transform makes this the containing block for fixed descendants
      // (the audio player), so they lay out inside the pinned frame.
      style={{
        width: width ?? '100%',
        height: height ?? '100dvh',
        transform: 'translateZ(0)',
      }}
    >
      <style>{CAPTURE_CSS}</style>
      <DemoReleasesExperience
        variant='founder'
        capturePlayer
        captureReleases={HERO_SHELL_RELEASES}
      />
    </div>
  );
}

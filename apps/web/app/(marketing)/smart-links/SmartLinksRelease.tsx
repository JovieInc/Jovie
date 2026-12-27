'use client';

import { useSyncExternalStore } from 'react';
import {
  MarketingFeatureHeroBackdrop,
  type MarketingFeatureHeroBackdropPicture,
} from '@/components/marketing/MarketingFeatureHeroBackdrop';
import { DEMO_ARTIST_IVO_LINDQVIST } from '@/data/demoArtists';
import { LIVE_EXAMPLE_HREF } from '@/data/marketing/smartLinksPageCopy';

/**
 * The shared demo artist's two latest releases (JOV-17951). Each release
 * carries its own out-of-focus backdrop, keyed by its cover's file name, so
 * the sharp cover in the phone and the blurred picture behind it always
 * show the same release (Tim, 2026-12-24). The dial opens the live example
 * smart link, so the action stays real.
 */
const [FIRST, SECOND] = DEMO_ARTIST_IVO_LINDQVIST.releases;
if (!FIRST || !SECOND) throw new Error('Demo releases missing.');

function demoRelease(release: typeof FIRST) {
  return {
    title: release.title,
    art: release.src,
    backdrop: release.src.replace(
      /^.*\/|\.webp$/g,
      ''
    ) as MarketingFeatureHeroBackdropPicture,
    href: LIVE_EXAMPLE_HREF,
  };
}

export const SMART_LINKS_RELEASES = [
  demoRelease(FIRST),
  demoRelease(SECOND),
] as const;

// The backdrop and the dial sit in different parts of the server-rendered hero.
// A store lets them agree without a provider, whose client reference would add
// about 300 bytes to a page that sits at its HTML size limit.
let index: 0 | 1 = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    // Leaving the page starts the next visit on the first release again.
    if (listeners.size === 0) index = 0;
  };
}

function toggle() {
  index = index === 0 ? 1 : 0;
  for (const listener of listeners) listener();
}

export function useSmartLinksRelease() {
  const current = useSyncExternalStore(
    subscribe,
    () => index,
    () => 0 as const
  );
  return { index: current, release: SMART_LINKS_RELEASES[current], toggle };
}

/** The hero backdrop for whichever release the phone shows. */
export function SmartLinksBackdrop() {
  const { release } = useSmartLinksRelease();
  return <MarketingFeatureHeroBackdrop picture={release.backdrop} />;
}

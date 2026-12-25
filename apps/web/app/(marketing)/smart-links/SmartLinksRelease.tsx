'use client';

import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from 'react';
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

type SmartLinksReleaseState = Readonly<{
  index: number;
  toggle: () => void;
}>;

const SmartLinksReleaseContext = createContext<SmartLinksReleaseState>({
  index: 0,
  toggle: () => {},
});

export function SmartLinksReleaseProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const [index, setIndex] = useState(0);
  const value = useMemo(
    () => ({ index, toggle: () => setIndex(i => (i === 0 ? 1 : 0)) }),
    [index]
  );
  return (
    <SmartLinksReleaseContext.Provider value={value}>
      {children}
    </SmartLinksReleaseContext.Provider>
  );
}

export function useSmartLinksRelease() {
  const { index, toggle } = useContext(SmartLinksReleaseContext);
  const release =
    index === 0 ? SMART_LINKS_RELEASES[0] : SMART_LINKS_RELEASES[1];
  return { index, release, toggle };
}

/** The hero backdrop for whichever release the phone shows. */
export function SmartLinksBackdrop() {
  const { release } = useSmartLinksRelease();
  return <MarketingFeatureHeroBackdrop picture={release.backdrop} />;
}

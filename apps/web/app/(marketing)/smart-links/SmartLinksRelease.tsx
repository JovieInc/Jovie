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
export const SMART_LINKS_RELEASES = DEMO_ARTIST_IVO_LINDQVIST.releases
  .slice(0, 2)
  .map(release => ({
    title: release.title,
    art: release.src,
    backdrop: release.src
      .split('/')
      .pop()!
      .replace(/\.webp$/, '') as MarketingFeatureHeroBackdropPicture,
    href: LIVE_EXAMPLE_HREF,
  }));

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
  return { index, release: SMART_LINKS_RELEASES[index]!, toggle };
}

/** The hero backdrop for whichever release the phone shows. */
export function SmartLinksBackdrop() {
  const { release } = useSmartLinksRelease();
  return <MarketingFeatureHeroBackdrop picture={release.backdrop} />;
}

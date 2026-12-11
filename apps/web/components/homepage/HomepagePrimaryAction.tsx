// @coverage-via apps/web/tests/unit/home/HomepageEditorialHero.test.tsx
'use client';

import dynamic from 'next/dynamic';
import type { HeroSpotifySearchProps } from '@/components/features/home/HeroSpotifySearch';

/** Placeholder while the client-only hero search chunk hydrates. */
export function HomepagePrimaryActionLoading() {
  return <div className='min-h-14 w-full' aria-hidden />;
}

const HeroSpotifySearch = dynamic(
  () =>
    import('@/components/features/home/HeroSpotifySearch').then(
      module => module.HeroSpotifySearch
    ),
  {
    // Static prerender of `/` must not execute the Spotify search query hook
    // without the marketing layout's QueryClientProvider in the tree.
    ssr: false,
    loading: () => <HomepagePrimaryActionLoading />,
  }
);

/**
 * Certified homepage conversion (JOV-5864 / JOV-5085).
 * The waitlist gate runs after verified auth on /start. It must not replace
 * this name search with Request access, Get started, or a waitlist-first link.
 */
export function HomepagePrimaryAction(props: HeroSpotifySearchProps) {
  return <HeroSpotifySearch {...props} />;
}

export type { HeroSpotifySearchProps };

import { vi } from 'vitest';

/** Eager HeroSpotifySearch for tests; production uses next/dynamic with ssr:false. */
vi.mock('next/dynamic', async () => {
  const { HeroSpotifySearch } = await import(
    '@/components/features/home/HeroSpotifySearch'
  );
  return {
    default: () => HeroSpotifySearch,
  };
});

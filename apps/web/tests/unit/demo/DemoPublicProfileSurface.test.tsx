import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileIdentityHeader } from '@/features/profile/ProfileIdentityHeader';
import { resolveProfileSurfaceState } from '@/features/profile/profile-surface-state';
import type { StaticArtistPageProps } from '@/features/profile/StaticArtistPage';
import { INTERNAL_DJ_DEMO_PERSONA } from '@/lib/demo-personas';
import { RESERVED_USERNAMES } from '@/lib/validation/username-core';

const mockStaticArtistPage = vi.hoisted(() => vi.fn());

vi.mock('@/features/profile/StaticArtistPage', () => ({
  StaticArtistPage: (props: unknown) => {
    mockStaticArtistPage(props);
    return <div data-testid='static-artist-page' />;
  },
}));

vi.mock('@/features/demo/DemoClientProviders', () => ({
  DemoClientProviders: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));

describe('DemoPublicProfileSurface', () => {
  beforeEach(() => {
    mockStaticArtistPage.mockClear();
  });

  it('links the demo public profile to no payment or personal account', async () => {
    const { DemoPublicProfileSurface } = await import(
      '@/features/demo/DemoPublicProfileSurface'
    );

    render(<DemoPublicProfileSurface />);

    expect(mockStaticArtistPage).toHaveBeenCalledTimes(1);
    const { artist, socialLinks } = mockStaticArtistPage.mock
      .calls[0]?.[0] as StaticArtistPageProps;
    expect(RESERVED_USERNAMES).toContain(artist.handle);
    expect(artist.venmo_handle).toBeUndefined();
    expect(socialLinks.map(link => link.platform)).toEqual([
      'spotify',
      'instagram',
      'youtube',
    ]);
    for (const link of socialLinks) {
      expect(new URL(link.url).pathname).toMatch(/^\/(search\/.*)?$/u);
    }
  });

  it('renders the demo artist photo in the compact fixture', async () => {
    const { DemoPublicProfileSurface } = await import(
      '@/features/demo/DemoPublicProfileSurface'
    );
    render(<DemoPublicProfileSurface />);
    const props = mockStaticArtistPage.mock
      .calls[0]?.[0] as StaticArtistPageProps;
    expect(props.presentation).toBe('compact-preview');
    expect(props.tourDates).toHaveLength(
      INTERNAL_DJ_DEMO_PERSONA.tourDates.length
    );
    const state = resolveProfileSurfaceState({
      artist: props.artist,
      socialLinks: props.socialLinks,
      hasPlayableDestinations: true,
      activeSubtitle: 'Artist profile',
    });
    expect(state.heroImageUrl).toBe(
      '/img/demo-artists/ivo-lindqvist/white-building.webp'
    );

    render(
      <ProfileIdentityHeader
        name={props.artist.name}
        handle={props.artist.handle}
        imageUrl={state.heroImageUrl}
        profileHref={`/${props.artist.handle}`}
        listenHref={`/${props.artist.handle}/listen`}
      />
    );
    const portrait = screen.getByTestId('profile-identity-portrait');
    expect(portrait.querySelector('img')).not.toBeNull();
  });
});

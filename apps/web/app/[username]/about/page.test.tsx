/**
 * Regression: screenshot CI's noop database has no `unfazed` row, and the
 * about route used to call notFound() for that reserved capture profile.
 * The profile root already renders the fixture without a lookup. This page
 * must do the same, and a real missing profile must still 404.
 */

import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicProfileLoaderResult } from '@/app/[username]/_lib/public-profile-loader';
import AboutPage, { generateMetadata } from '@/app/[username]/about/page';

const { getProfileAndLinksMock, notFoundMock } = vi.hoisted(() => ({
  getProfileAndLinksMock: vi.fn(),
  notFoundMock: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('server-only', () => ({}));

vi.mock('next/navigation', () => ({
  notFound: notFoundMock,
}));

vi.mock('@/app/[username]/_lib/public-profile-loader', () => ({
  getProfileAndLinks: (...args: unknown[]) => getProfileAndLinksMock(...args),
}));

const {
  getCreditedArtistsWithProfilesMock,
  getStructuredReleaseCollaboratorsMock,
  getReleasesForProfileLiteMock,
} = vi.hoisted(() => ({
  getCreditedArtistsWithProfilesMock: vi.fn(),
  getStructuredReleaseCollaboratorsMock: vi.fn(),
  getReleasesForProfileLiteMock: vi.fn(),
}));

vi.mock('@/lib/discography/artist-queries', () => ({
  getCreditedArtistsWithProfiles: getCreditedArtistsWithProfilesMock,
  getStructuredReleaseCollaborators: getStructuredReleaseCollaboratorsMock,
}));

vi.mock('@/lib/discography/queries', () => ({
  getReleasesForProfileLite: getReleasesForProfileLiteMock,
}));

const { getPublicAboutFactsMock } = vi.hoisted(() => ({
  getPublicAboutFactsMock: vi.fn(),
}));

vi.mock('@/lib/profile/person-facts/person-facts.server', () => ({
  getPublicAboutFacts: getPublicAboutFactsMock,
}));

vi.mock('@/features/profile/views/ProfileIntentPage', () => ({
  ProfileIntentPage: ({
    artistHandle,
    children,
  }: {
    artistHandle: string;
    children: ReactNode;
  }) =>
    createElement(
      'section',
      { 'data-testid': 'profile-intent', 'data-handle': artistHandle },
      children
    ),
}));

vi.mock('@/features/profile/views/AboutView', () => ({
  AboutView: ({
    artist,
    aboutFacts,
  }: {
    artist: { handle: string; name: string; song_bio?: string };
    aboutFacts?: unknown;
  }) =>
    createElement('div', {
      'data-testid': 'about-view',
      'data-handle': artist.handle,
      'data-name': artist.name,
      'data-song-bio': artist.song_bio,
      'data-about-facts': JSON.stringify(aboutFacts ?? null),
    }),
}));

const NOT_FOUND_RESULT: PublicProfileLoaderResult = {
  profile: null,
  links: [],
  contacts: [],
  creatorIsPro: false,
  creatorClerkId: null,
  creatorMetaPixelId: null,
  genres: null,
  latestRelease: null,
  pressPhotos: [],
  status: 'not_found',
};

describe('public profile about route', () => {
  beforeEach(() => {
    getProfileAndLinksMock.mockReset();
    notFoundMock.mockClear();
    getProfileAndLinksMock.mockResolvedValue(NOT_FOUND_RESULT);
    getCreditedArtistsWithProfilesMock.mockReset().mockResolvedValue([]);
    getStructuredReleaseCollaboratorsMock.mockReset().mockResolvedValue([]);
    getReleasesForProfileLiteMock.mockReset().mockResolvedValue([]);
    getPublicAboutFactsMock.mockReset().mockResolvedValue(null);
  });

  const modelProfileResult = (settings: Record<string, unknown> | null) =>
    ({
      ...NOT_FOUND_RESULT,
      status: 'ok',
      profile: {
        id: 'profile-2',
        username: 'maelle',
        display_name: 'Maelle Fenwick',
        bio: null,
        settings,
      },
    }) as unknown as PublicProfileLoaderResult;

  const aboutFactsAttr = (html: string) => {
    const match = /data-about-facts="([^"]*)"/.exec(html);
    return JSON.parse((match?.[1] ?? 'null').replaceAll('&quot;', '"'));
  };

  it('passes public role facts with the owner unit to the About view', async () => {
    getProfileAndLinksMock.mockResolvedValue(
      modelProfileResult({ personFactsUnit: 'metric' })
    );
    getPublicAboutFactsMock.mockResolvedValue({
      roles: ['model'],
      facts: [{ fieldKey: 'height', value: { mm: 1778 } }],
    });

    const html = renderToStaticMarkup(
      await AboutPage({ params: Promise.resolve({ username: 'maelle' }) })
    );

    expect(getPublicAboutFactsMock).toHaveBeenCalledWith('profile-2');
    expect(aboutFactsAttr(html)).toEqual({
      roles: ['model'],
      facts: [{ fieldKey: 'height', value: { mm: 1778 } }],
      unit: 'metric',
    });
  });

  it('keeps the About page when the public facts read fails', async () => {
    getProfileAndLinksMock.mockResolvedValue(modelProfileResult(null));
    getPublicAboutFactsMock.mockRejectedValue(new Error('db down'));

    const html = renderToStaticMarkup(
      await AboutPage({ params: Promise.resolve({ username: 'maelle' }) })
    );

    expect(html).toContain('data-handle="maelle"');
    expect(aboutFactsAttr(html)).toBeNull();
  });

  describe('while no bio was ever saved', () => {
    const render = async (profile: Record<string, unknown>) => {
      const result = modelProfileResult(null);
      getProfileAndLinksMock.mockResolvedValue({
        ...result,
        profile: { ...result.profile, ...profile },
      });
      return renderToStaticMarkup(
        await AboutPage({ params: Promise.resolve({ username: 'maelle' }) })
      );
    };
    const release = (title: string) => ({
      title,
      releaseType: 'album',
      releaseDate: '2024-01-01',
      artistNames: ['Maelle Fenwick'],
    });

    it('writes a claimed page’s bio from its songs', async () => {
      getReleasesForProfileLiteMock.mockResolvedValue([
        release('Tin Weather'),
        release('Night Bus Home'),
      ]);
      const html = await render({ is_claimed: true });
      expect(html).toContain('Tin Weather');
      expect(html).toContain('Night Bus Home');
    });

    it('reads no songs for an unclaimed page or an emptied bio', async () => {
      expect(await render({ is_claimed: false })).not.toContain('song-bio');
      expect(await render({ is_claimed: true, bio: '' })).not.toContain(
        'song-bio'
      );
      expect(getReleasesForProfileLiteMock).not.toHaveBeenCalled();
    });

    it('keeps the page when the songs cannot be read', async () => {
      getReleasesForProfileLiteMock.mockRejectedValue(new Error('db down'));
      const html = await render({ is_claimed: true });
      expect(html).toContain('data-handle="maelle"');
      expect(html).not.toContain('song-bio');
    });
  });

  it('starts the bio reads without waiting for the credits read', async () => {
    getProfileAndLinksMock.mockResolvedValue({
      ...NOT_FOUND_RESULT,
      status: 'ok',
      profile: {
        id: 'profile-1',
        username: 'tim',
        display_name: 'Tim White',
        bio: 'Producer of Never Say A Word.',
        spotify_id: '4Uwpa6zW3zzCSQvooQNksm',
        settings: null,
      },
    } as unknown as PublicProfileLoaderResult);

    let releaseCredits: (value: never[]) => void = () => undefined;
    getStructuredReleaseCollaboratorsMock.mockReturnValue(
      new Promise<never[]>(resolve => {
        releaseCredits = resolve;
      })
    );

    const pending = AboutPage({ params: Promise.resolve({ username: 'tim' }) });

    // The credits read is still in flight; the bio reads must already be out.
    await vi.waitFor(() => {
      expect(getStructuredReleaseCollaboratorsMock).toHaveBeenCalledOnce();
      expect(getReleasesForProfileLiteMock).toHaveBeenCalledWith('profile-1');
      expect(getCreditedArtistsWithProfilesMock).toHaveBeenCalledWith(
        'profile-1'
      );
    });

    releaseCredits([]);
    const html = renderToStaticMarkup(await pending);
    expect(html).toContain('data-handle="tim"');
  });

  it('renders the reserved unfazed about fixture without a profile lookup', async () => {
    const page = await AboutPage({
      params: Promise.resolve({ username: 'Unfazed' }),
    });
    const html = renderToStaticMarkup(page);

    expect(getProfileAndLinksMock).not.toHaveBeenCalled();
    expect(notFoundMock).not.toHaveBeenCalled();
    expect(html).toContain('data-testid="about-view"');
    expect(html).toContain('data-handle="unfazed"');
    expect(html).toContain('data-name="Unfazed"');
  });

  it('still 404s a profile the loader cannot find', async () => {
    await expect(
      AboutPage({ params: Promise.resolve({ username: 'missing' }) })
    ).rejects.toThrow('NEXT_NOT_FOUND');

    expect(getProfileAndLinksMock).toHaveBeenCalledWith('missing');
    expect(notFoundMock).toHaveBeenCalledOnce();
  });

  it('noindexes the reserved unfazed about page without a profile lookup', async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ username: 'unfazed' }),
    });

    expect(getProfileAndLinksMock).not.toHaveBeenCalled();
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toEqual({ absolute: 'About · Unfazed · Jovie' });
  });
});

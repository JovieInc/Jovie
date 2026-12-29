import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook } from '@testing-library/react';
import { type ReactElement, type ReactNode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { queryKeys } from '@/lib/queries';
import type { EventRecord } from '@/lib/queries/useEventsQuery';
import {
  EntityResolutionProvider,
  NULL_ENTITY_RESOLUTION,
  useEntityResolution,
} from './EntityResolutionProvider';

function makeRelease(
  id: string,
  overrides: Partial<ReleaseViewModel> = {}
): ReleaseViewModel {
  return {
    profileId: 'p1',
    id,
    title: `Release ${id}`,
    artworkUrl: 'https://example.com/cover.jpg',
    artistNames: ['Tim'],
    releaseDate: '2026-03-14',
    status: 'released',
    slug: id,
    smartLinkPath: `/r/${id}`,
    providers: [],
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    ...overrides,
  } as ReleaseViewModel;
}

function makeEvent(id: string): EventRecord {
  return {
    id,
    title: `Event ${id}`,
    subtitle: 'Brooklyn, NY · Bandsintown',
    eventDate: '2026-06-01T20:00:00Z',
    timezone: 'America/New_York',
    eventType: 'tour',
    confirmationStatus: 'confirmed',
    providerKey: 'bandsintown',
    reviewedAt: null,
    lastSyncedAt: null,
    venue: 'Sunset',
    city: 'Brooklyn',
    provider: 'Bandsintown',
  };
}

function wrapperWithClient(
  client: QueryClient,
  profileId: string | null
): (p: { readonly children: ReactNode }) => ReactElement {
  return function Wrapper({ children }) {
    return (
      <QueryClientProvider client={client}>
        <EntityResolutionProvider profileId={profileId}>
          {children}
        </EntityResolutionProvider>
      </QueryClientProvider>
    );
  };
}

function CacheWriter({
  client,
}: Readonly<{ client: QueryClient }>): ReactElement | null {
  useState(() => {
    client.setQueryData(queryKeys.releases.matrix('p1'), [
      makeRelease('rel_sync'),
    ]);
    return null;
  });
  return null;
}

describe('EntityResolutionProvider', () => {
  it('returns NULL_ENTITY_RESOLUTION when no provider is mounted', () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useEntityResolution('release', 'r1'), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    expect(result.current).toEqual(NULL_ENTITY_RESOLUTION);
  });

  it('returns NULL when profileId is null/undefined', () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useEntityResolution('release', 'r1'), {
      wrapper: wrapperWithClient(client, null),
    });
    expect(result.current.ref).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
  });

  it('does NOT trigger a fetch — fetchQuery is never called', () => {
    const client = new QueryClient();
    const fetchSpy = vi.spyOn(client, 'fetchQuery');
    renderHook(() => useEntityResolution('release', 'r1'), {
      wrapper: wrapperWithClient(client, 'p1'),
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('resolves a release from cached matrix data', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.releases.matrix('p1'), [
      makeRelease('rel_1', { title: 'Sober' }),
    ]);
    const { result } = renderHook(
      () => useEntityResolution('release', 'rel_1'),
      { wrapper: wrapperWithClient(client, 'p1') }
    );
    expect(result.current.ref?.label).toBe('Sober');
    expect(result.current.ref?.thumbnail).toBe('https://example.com/cover.jpg');
    expect(result.current.ref?.meta?.kind).toBe('release');
  });

  it('withholds private artwork and titles after invalidation until a successful scoped read', async () => {
    const client = new QueryClient();
    const key = queryKeys.releases.matrix('p1');
    client.setQueryData(key, [
      makeRelease('rel_private', { title: 'Private work' }),
    ]);
    const { result } = renderHook(
      () => useEntityResolution('release', 'rel_private'),
      {
        wrapper: wrapperWithClient(client, 'p1'),
      }
    );
    expect(result.current.ref?.thumbnail).toBe('https://example.com/cover.jpg');
    await act(async () => {
      await client.invalidateQueries({ queryKey: key });
    });
    expect(result.current.ref).toBeUndefined();
    await act(async () => {
      client
        .getQueryCache()
        .find({ queryKey: key })
        ?.setState({
          status: 'error',
          error: new Error('Access revoked'),
          errorUpdateCount: 1,
        });
    });
    expect(result.current.ref).toBeUndefined();
    await act(async () => {
      client.setQueryData(key, [
        makeRelease('rel_private', {
          title: 'Current permitted title',
          artworkUrl: undefined,
        }),
      ]);
    });
    expect(result.current.ref?.label).toBe('Current permitted title');
    expect(result.current.ref?.thumbnail).toBeUndefined();
  });

  it('refreshes release chips when the cached matrix key updates', async () => {
    const client = new QueryClient();
    const { result } = renderHook(
      () => useEntityResolution('release', 'rel_later'),
      { wrapper: wrapperWithClient(client, 'p1') }
    );

    expect(result.current.ref).toBeUndefined();
    expect(
      client.getQueryState(queryKeys.releases.matrix('p1'))
    ).toBeUndefined();

    await act(async () => {
      client.setQueryData(queryKeys.releases.matrix('p1'), [
        makeRelease('rel_later', { title: 'Late Arrival' }),
      ]);
      await Promise.resolve();
    });

    expect(result.current.ref?.label).toBe('Late Arrival');
  });

  it('ignores unrelated release detail cache updates', async () => {
    const client = new QueryClient();
    let renderCount = 0;
    renderHook(
      () => {
        renderCount += 1;
        return useEntityResolution('release', 'rel_detail');
      },
      { wrapper: wrapperWithClient(client, 'p1') }
    );

    await act(async () => {
      client.setQueryData(queryKeys.releases.detail('p1', 'rel_detail'), {
        id: 'rel_detail',
      });
      await Promise.resolve();
    });

    expect(renderCount).toBe(1);
  });

  it('ignores entity cache updates for other profiles', async () => {
    const client = new QueryClient();
    let renderCount = 0;
    const { result } = renderHook(
      () => {
        renderCount += 1;
        return useEntityResolution('release', 'rel_other_profile');
      },
      { wrapper: wrapperWithClient(client, 'p1') }
    );

    await act(async () => {
      client.setQueryData(queryKeys.releases.matrix('p2'), [
        makeRelease('rel_other_profile', { title: 'Wrong profile' }),
      ]);
      client.setQueryData(queryKeys.events.list('p2'), [makeEvent('evt_p2')]);
      await Promise.resolve();
    });

    expect(result.current.ref).toBeUndefined();
    expect(renderCount).toBe(1);
  });

  it('defers cache notifications that happen during child render', async () => {
    const client = new QueryClient();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <QueryClientProvider client={client}>
        <EntityResolutionProvider profileId='p1'>
          <CacheWriter client={client} />
        </EntityResolutionProvider>
      </QueryClientProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(
      errorSpy.mock.calls.some(args =>
        String(args[0]).includes('Cannot update a component')
      )
    ).toBe(false);
    errorSpy.mockRestore();
  });

  it('returns undefined when release id is not in the cache', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.releases.matrix('p1'), [
      makeRelease('rel_1'),
    ]);
    const { result } = renderHook(
      () => useEntityResolution('release', 'rel_missing'),
      { wrapper: wrapperWithClient(client, 'p1') }
    );
    expect(result.current.ref).toBeUndefined();
  });

  it('resolves an event from cached events list', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.events.list('p1'), [makeEvent('evt_1')]);
    const { result } = renderHook(() => useEntityResolution('event', 'evt_1'), {
      wrapper: wrapperWithClient(client, 'p1'),
    });
    expect(result.current.ref?.label).toBe('Event evt_1');
    expect(result.current.ref?.meta?.kind).toBe('event');
  });

  it('returns undefined for artist (no profile-scoped cache)', () => {
    const client = new QueryClient();
    const { result } = renderHook(
      () => useEntityResolution('artist', 'art_1'),
      { wrapper: wrapperWithClient(client, 'p1') }
    );
    expect(result.current.ref).toBeUndefined();
  });

  it('resolves the own profile from server props, with or without a QueryClient', () => {
    const withClient = renderHook(() => useEntityResolution('profile', 'p1'), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={new QueryClient()}>
          <EntityResolutionProvider
            profileId='p1'
            ownProfileLabel='  Tim White  '
            ownProfileAvatarUrl='https://example.com/tim.jpg'
          >
            {children}
          </EntityResolutionProvider>
        </QueryClientProvider>
      ),
    });
    expect(withClient.result.current).toEqual({
      ref: {
        kind: 'profile',
        id: 'p1',
        label: 'Tim White',
        thumbnail: 'https://example.com/tim.jpg',
      },
      isLoading: false,
    });

    const withoutClient = renderHook(
      () => useEntityResolution('profile', 'p1'),
      {
        wrapper: ({ children }) => (
          <EntityResolutionProvider profileId='p1' ownProfileLabel='Tim White'>
            {children}
          </EntityResolutionProvider>
        ),
      }
    );
    expect(withoutClient.result.current.ref).toEqual({
      kind: 'profile',
      id: 'p1',
      label: 'Tim White',
    });
  });

  it.each([
    ['another profile id', 'p1', 'Tim White', 'p2'],
    ['a blank own label', 'p1', '   ', 'p1'],
    ['a missing own label', 'p1', undefined, 'p1'],
    ['no signed-in profile', null, 'Tim White', 'p1'],
  ] as const)(
    'never resolves a profile chip for %s',
    (_case, profileId, ownProfileLabel, tokenId) => {
      const { result } = renderHook(
        () => useEntityResolution('profile', tokenId),
        {
          wrapper: ({ children }) => (
            <QueryClientProvider client={new QueryClient()}>
              <EntityResolutionProvider
                profileId={profileId}
                ownProfileLabel={ownProfileLabel}
              >
                {children}
              </EntityResolutionProvider>
            </QueryClientProvider>
          ),
        }
      );
      expect(result.current).toEqual(NULL_ENTITY_RESOLUTION);
    }
  );

  it('returns undefined for track (no query hook yet)', () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useEntityResolution('track', 'trk_1'), {
      wrapper: wrapperWithClient(client, 'p1'),
    });
    expect(result.current.ref).toBeUndefined();
  });
});

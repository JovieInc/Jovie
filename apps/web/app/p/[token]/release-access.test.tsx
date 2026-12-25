import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import Legacy, { generateMetadata } from '@/app/p/[token]/page';
import { releaseRedirect } from '@/lib/library/release-redirect';
import { rewriteReleaseAccess } from '@/lib/library/release-rewrite';
import { redactSensitiveString } from '@/lib/sentry/redact-sensitive';
import Page, { metadata } from './release-access';

const mocks = vi.hoisted(() => ({
  merch: false,
  token: 'first',
  key: 'first',
  open: false,
  track: vi.fn(),
  moved: vi.fn(),
}));
vi.mock('@/components/providers/ClientProviders', () => ({
  ClientProviders: () => null,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw Error('404');
  },
  redirect: (path: string) => {
    throw Error('307 ' + path);
  },
}));
vi.mock('next/headers', () => ({
  headers: async () =>
    new Headers({
      'x-release-key': mocks.key,
      'x-release-attribution': 'utm_source=post',
    }),
}));
vi.mock('@/lib/profile/public-creator-visibility.server', () => ({
  readPublicCreatorVisibilityByUsername: async () => ({ id: 'creator' }),
}));
vi.mock('@/lib/discography/slug', () => ({
  findRedirectByOldSlug: mocks.moved,
}));
vi.mock('@/lib/library/release-access.server', () => ({
  releaseIsOpen: () => mocks.open,
  privateTrackView: mocks.track,
}));
vi.mock('@/components/site/PublicPageShell', () => ({
  PublicPageShell: () => null,
}));
vi.mock('@/app/p/[token]/private-asset-share-page-data', () => ({
  getPrivateAssetSharePageData: async (token: string) =>
    token === mocks.token
      ? {
          status: 'ready',
          view: {
            smartLinkPath: '/finch/song',
            title: 'Hidden title',
            itemKind: mocks.merch ? 'merch' : 'release',
            assetId: 'merch-11111111-1111-4111-8111-111111111111',
            artistHandle: 'finch',
            artworkUrl: 'cover.jpg',
            previewUrl: 'preview.mp3',
          },
        }
      : { status: 'not_found' },
}));
const page = (...segments: string[]) =>
  Page({ params: Promise.resolve({ segments }) });
const old = (token: string) => Legacy({ params: Promise.resolve({ token }) });
beforeEach(() => {
  mocks.merch = false;
  mocks.open = false;
  mocks.key = 'first';
  mocks.token = 'first';
  mocks.moved.mockReset();
});
it('redirects a valid old link temporarily and drops keys after publication', async () => {
  await expect(old('first')).rejects.toThrow('307 /finch/song?key=first');
  mocks.open = true;
  await expect(old('first')).rejects.toThrow(/^307 \/finch\/song$/);
  await expect(page('finch', 'song')).rejects.toThrow(
    /^307 \/finch\/song\?utm_source=post$/
  );
});
it('keeps disabled and rotated tokens closed on both paths', async () => {
  await expect(old('disabled')).rejects.toThrow('404');
  expect((await page('finch', 'song')).props.children.props.view.title).toBe(
    'Hidden title'
  );
  mocks.token = 'second';
  await expect(old('first')).rejects.toThrow('404');
  await expect(page('finch', 'song')).rejects.toThrow(
    /^307 \/finch\/song\?utm_source=post$/
  );
  mocks.key = 'second';
  expect((await page('finch', 'song')).props.children.props.view.title).toBe(
    'Hidden title'
  );
});
it('binds keys to the exact release and track and preserves attribution on rename', async () => {
  await expect(page('other', 'song')).rejects.toThrow(
    '307 /other/song?utm_source=post'
  );
  mocks.track.mockResolvedValue({ title: 'Track A' });
  expect(
    (await page('finch', 'song', 'track')).props.children.props.view.title
  ).toBe('Track A');
  mocks.moved.mockResolvedValue({ type: 'release', currentSlug: 'song' });
  await expect(page('finch', 'old', 'track')).rejects.toThrow(
    '307 /finch/song/track?utm_source=post&key=first'
  );
});
it('never emits private metadata or interprets a missing key as authorization', async () => {
  mocks.key = '';
  await expect(page('finch', 'song')).rejects.toThrow('404');
  const legacy = await generateMetadata({
    params: Promise.resolve({ token: 'first' }),
  });
  expect(JSON.stringify([legacy, metadata])).not.toMatch(
    /Hidden title|cover.jpg|preview.mp3/
  );
});
it('keeps plain requests cached and keyed responses private and script-free', () => {
  expect(
    rewriteReleaseAccess(new NextRequest('https://jov.ie/finch/song'))
  ).toBeNull();
  const res = rewriteReleaseAccess(
    new NextRequest('https://jov.ie/finch/song?key=first')
  );
  expect(res?.headers.get('x-middleware-rewrite')).toBe(
    'https://jov.ie/p/release-access'
  );
  expect(res?.headers.get('cache-control')).toContain('no-store');
  expect(res?.headers.get('referrer-policy')).toBe('no-referrer');
  expect(res?.headers.get('x-robots-tag')).toContain('noindex');
  expect(res?.headers.get('content-security-policy')).toContain(
    "script-src 'none'"
  );
  expect(
    redactSensitiveString('GET /finch/song?key=first&utm_source=post')
  ).not.toContain('first');
  expect(
    releaseRedirect(
      '/finch/song',
      new URLSearchParams('key=first&utm_source=post')
    )
  ).toBe('/finch/song?utm_source=post');
});

it('binds a merch preview to the exact card and artist and discards a reset key', async () => {
  mocks.merch = true;
  const id = '11111111-1111-4111-8111-111111111111';
  await expect(
    Legacy({
      params: Promise.resolve({ token: 'first' }),
      searchParams: Promise.resolve({ utm_source: 'poster', key: 'wrong' }),
    })
  ).rejects.toThrow('307 /finch/merch/' + id + '?utm_source=poster&key=first');
  expect(
    JSON.stringify(
      await generateMetadata({ params: Promise.resolve({ token: 'first' }) })
    )
  ).not.toContain('Hidden title');
  await expect(page('finch', 'merch', id)).resolves.toBeDefined();
  await expect(page('other', 'merch', id)).rejects.toThrow(
    '307 /other/merch/' + id + '?utm_source=post'
  );
  await expect(page('finch', 'merch', id.slice(0, -1) + '2')).rejects.toThrow(
    '307 /finch/merch/'
  );
  mocks.token = 'second';
  await expect(old('first')).rejects.toThrow('404');
  await expect(page('finch', 'merch', id)).rejects.toThrow(
    '307 /finch/merch/' + id + '?utm_source=post'
  );
});

vi.mock('@/lib/library/merch-access.server', () => ({
  merchIsOpen: () => mocks.open,
}));

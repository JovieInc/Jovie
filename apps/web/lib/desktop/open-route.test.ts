import { describe, expect, it } from 'vitest';
import { getDesktopOpenRoute } from './open-route';

describe('desktop open destinations', () => {
  it.each([
    ['/app', 'next=/signin', '/app'],
    ['/app/chats', 'q=private', '/app/chats'],
    [
      '/app/chat',
      'q=send+this&skill=run&panel=profile',
      '/app/chat?panel=profile',
    ],
    [
      '/app/chat/track_42-a',
      'code=private&from=onboarding',
      '/app/chat/track_42-a',
    ],
    ['/app/chat', 'panel=admin&redirect_url=https://example.com', '/app/chat'],
    [
      '/app/contacts',
      'list=all&tab=audience&email=private',
      '/app/contacts?tab=audience&list=all',
    ],
    [
      '/app/contacts',
      'tab=insights&tab=other&list=bad',
      '/app/contacts?tab=insights',
    ],
    ['/app/contacts', 'tab=unknown&work=123', '/app/contacts'],
    [
      '/app/library',
      'document=doc-1&stage=idea&preset=documents&rules=1',
      '/app/library?preset=documents&stage=idea&document=doc-1',
    ],
    [
      '/app/library',
      'work=ep_42&view=releases',
      '/app/library?view=releases&work=ep_42',
    ],
    [
      '/app/library',
      'document=%2F%2Fother.test&work=a%26code%3Db&stage=bogus&view=admin',
      '/app/library',
    ],
    ['/app/library', `work=${'x'.repeat(129)}`, '/app/library'],
    ['/app/tasks', 'runtime=electron&state=private', '/app/tasks'],
    ['/app/presence', 'token=private', '/app/presence'],
    ['/app/releases', 'desktop_return=/app/ov', '/app/releases'],
    ['/app/calendar', '', '/app/calendar'],
  ])('preserves only page state on %s?%s', (pathname, query, expected) => {
    expect(getDesktopOpenRoute(pathname, new URLSearchParams(query))).toBe(
      expected
    );
  });

  it.each(['kit=artboard', 'promotion=release', 'view=approved-photos'])(
    'does not offer a generic Work link instead of the active %s page',
    query => {
      expect(
        getDesktopOpenRoute('/app/library', new URLSearchParams(query))
      ).toBeNull();
    }
  );

  it.each([
    '/',
    'https://example.com/app',
    '//example.com/app',
    '/%2fexample.com',
    '/signin',
    '/auth-return',
    '/api/desktop/download',
    '/app/unknown',
    '/app/ov',
    '/app/settings',
    '/app/chat/',
    '/app/chat/../signin',
    '/app/chat/%2F%2Fevil',
    '/app/chat/a\\b',
    '/app/chat/thread#fragment',
    `/app/chat/${'x'.repeat(129)}`,
  ])('omits the prompt for %s', path => {
    expect(getDesktopOpenRoute(path, new URLSearchParams())).toBeNull();
  });
});

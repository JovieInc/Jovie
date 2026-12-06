import type { Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import { buildAudienceContactsRedirectPath } from '@/app/app/(shell)/audience/page';
import { APP_ROUTES } from '@/constants/routes';
import {
  isProductionNavigationReady,
  PRODUCTION_AUTH_DASHBOARD_TABS,
  productionNavigationLocation,
  waitForProductionNavigation,
} from '@/tests/e2e/utils/production-auth-navigation';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

const origin = 'https://exact-build.example.com';
const [audience, releases] = PRODUCTION_AUTH_DASHBOARD_TABS;

describe('production auth dashboard navigation', () => {
  it('accepts the actual Audience redirect and preserves its filters', () => {
    const destination = new URL(
      buildAudienceContactsRedirectPath({
        tab: 'contacts',
        q: 'listener',
        segment: ['new', 'returning'],
      }),
      origin
    );

    expect(destination.pathname).toBe(APP_ROUTES.CONTACTS);
    expect(destination.searchParams.getAll('tab')).toEqual(['audience']);
    expect(destination.searchParams.get('q')).toBe('listener');
    expect(destination.searchParams.getAll('segment')).toEqual([
      'new',
      'returning',
    ]);
    expect(isProductionNavigationReady(destination, origin, audience)).toBe(
      true
    );
  });

  it.each([
    APP_ROUTES.AUDIENCE,
    `${APP_ROUTES.AUDIENCE}?tab=audience`,
    APP_ROUTES.CONTACTS,
    `${APP_ROUTES.CONTACTS}?tab=contacts`,
    `${APP_ROUTES.CONTACTS}?tab=audience&tab=contacts`,
    `${APP_ROUTES.CONTACTS}?tab=contacts&tab=audience`,
    `${APP_ROUTES.CONTACTS}?tab=audience&tab=audience`,
    `${APP_ROUTES.SIGNIN}?tab=audience`,
    `https://wrong-build.example.com${APP_ROUTES.CONTACTS}?tab=audience`,
  ])('rejects a wrong or ambiguous Audience destination: %s', path => {
    expect(
      isProductionNavigationReady(new URL(path, origin), origin, audience)
    ).toBe(false);
  });

  it('still requires the Releases matrix at the exact deployment origin', () => {
    expect(
      isProductionNavigationReady(
        new URL(`${APP_ROUTES.LIBRARY}?view=releases&sort=date`, origin),
        origin,
        releases
      )
    ).toBe(true);
    for (const path of [
      APP_ROUTES.RELEASES,
      APP_ROUTES.LIBRARY,
      `${APP_ROUTES.LIBRARY}?view=assets`,
      `${APP_ROUTES.LIBRARY}?view=releases&view=assets`,
    ]) {
      expect(
        isProductionNavigationReady(new URL(path, origin), origin, releases)
      ).toBe(false);
    }
  });

  it('keeps the URL wait blocking and reports only the final origin and path on failure', async () => {
    const waitForURL = vi
      .fn<Page['waitForURL']>()
      .mockImplementation(async matcher => {
        if (typeof matcher !== 'function')
          throw new Error('Expected URL predicate');
        expect(
          matcher(new URL(`${APP_ROUTES.CONTACTS}?tab=contacts`, origin))
        ).toBe(false);
        throw new Error('Navigation timeout');
      });
    const page = {
      waitForURL,
      url: () =>
        `${origin}${APP_ROUTES.SIGNIN}?code=private-otp&callback=private-callback#private-fragment`,
    };

    await expect(
      waitForProductionNavigation(page, origin, audience, 20_000)
    ).rejects.toThrow(
      `Expected navigation to ${origin}${APP_ROUTES.CONTACTS}?tab=audience; observed ${origin}${APP_ROUTES.SIGNIN}.`
    );
    expect(waitForURL).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 20_000,
    });
  });

  it('omits credentials, query values, and fragments from navigation diagnostics', () => {
    const location = new URL(
      `${origin}${APP_ROUTES.CHAT}?code=private-otp&tab=private-tab#private-fragment`
    );
    location.username = 'fixture-user';
    location.password = 'fixture-password';
    expect(productionNavigationLocation(location.href)).toBe(
      `${origin}${APP_ROUTES.CHAT}`
    );
    expect(productionNavigationLocation('invalid-url')).toBe('unavailable');
  });

  it.each([
    'data:text/plain,private-payload',
    'file:///private/local/path',
    'blob:https://exact-build.example.com/private-object',
    'about:blank',
  ])('omits non-web locations from navigation diagnostics (%s)', url => {
    expect(productionNavigationLocation(url)).toBe('unavailable');
  });
});

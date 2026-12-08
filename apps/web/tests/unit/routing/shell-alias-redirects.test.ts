import { prepareDestination } from 'next/dist/shared/lib/router/utils/prepare-destination';
import {
  getRedirectUrl,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

type RedirectRule = {
  readonly destination: string;
  readonly permanent: boolean;
  readonly source: string;
};

const { redirectMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
}));

import ContactPage from '@/app/app/(shell)/contact/page';
import LegacyDashboardAudiencePage from '@/app/app/(shell)/dashboard/audience/page';
import DashboardChatPage from '@/app/app/(shell)/dashboard/chat/page';
import DashboardContactsPage from '@/app/app/(shell)/dashboard/contacts/page';
import DashboardLinksPage from '@/app/app/(shell)/dashboard/links/page';
import DashboardProfilePage from '@/app/app/(shell)/dashboard/profile/page';
import DashboardTippingPage from '@/app/app/(shell)/dashboard/tipping/page';
import DashboardTourDatesPage from '@/app/app/(shell)/dashboard/tour-dates/page';
import CanonicalProfilePage from '@/app/app/(shell)/profile/page';
import CanonicalTippingPage from '@/app/app/(shell)/tipping/page';

beforeEach(() => {
  redirectMock.mockClear();
});

describe('shell alias redirects', () => {
  it('redirects legacy analytics aliases straight to the Contacts audience tab', async () => {
    const nextConfigModule = await import('../../../next.config.js');
    const nextConfig = nextConfigModule.default ?? nextConfigModule;
    const redirects = (await nextConfig.redirects()) as RedirectRule[];

    for (const source of ['/app/analytics', '/app/dashboard/analytics']) {
      expect(redirects.find(redirect => redirect.source === source)).toEqual({
        source,
        destination: APP_ROUTES.CONTACTS_AUDIENCE,
        permanent: false,
      });
    }

    const response = await unstable_getResponseFromNextConfig({
      url: 'https://jov.ie/app/analytics?view=identified',
      nextConfig: { redirects: nextConfig.redirects },
    });

    expect(response.status).toBe(307);
    const redirectUrl = new URL(getRedirectUrl(response)!);
    expect(redirectUrl.pathname).toBe(APP_ROUTES.CONTACTS);
    expect(redirectUrl.searchParams.get('tab')).toBe('audience');
    expect(redirectUrl.searchParams.get('view')).toBe('identified');
  });

  it('redirects the legacy appearance alias to Account without a page stub', async () => {
    const nextConfigModule = await import('../../../next.config.js');
    const nextConfig = nextConfigModule.default ?? nextConfigModule;
    const redirects = (await nextConfig.redirects()) as RedirectRule[];

    expect(
      redirects.find(
        redirect => redirect.source === APP_ROUTES.SETTINGS_APPEARANCE
      )
    ).toEqual({
      source: APP_ROUTES.SETTINGS_APPEARANCE,
      destination: APP_ROUTES.SETTINGS_ACCOUNT,
      permanent: false,
    });
  });

  it('redirects the releases alias before rendering the authenticated shell', async () => {
    const nextConfigModule = await import('../../../next.config.js');
    const nextConfig = nextConfigModule.default ?? nextConfigModule;
    const redirects = (await nextConfig.redirects()) as RedirectRule[];

    expect(
      redirects.find(redirect => redirect.source === APP_ROUTES.RELEASES)
    ).toEqual({
      source: APP_ROUTES.RELEASES,
      destination: `${APP_ROUTES.LIBRARY}?view=releases`,
      permanent: false,
    });
  });

  it('redirects the legacy release list and tasks while retaining the downloads page', async () => {
    const nextConfigModule = await import('../../../next.config.js');
    const nextConfig = nextConfigModule.default ?? nextConfigModule;
    const redirects = (await nextConfig.redirects()) as RedirectRule[];

    expect(redirects).toEqual(
      expect.arrayContaining([
        {
          source: APP_ROUTES.DASHBOARD_RELEASES,
          destination: `${APP_ROUTES.LIBRARY}?view=releases`,
          permanent: false,
        },
        {
          source: `${APP_ROUTES.DASHBOARD_RELEASES}/:releaseId/tasks`,
          destination: `${APP_ROUTES.RELEASES}/:releaseId/tasks`,
          permanent: false,
        },
      ])
    );
    expect(redirects).not.toContainEqual(
      expect.objectContaining({
        source: `${APP_ROUTES.DASHBOARD_RELEASES}/:releaseId/downloads`,
      })
    );
  });

  it('preserves the task tab when redirecting a release task deep link', async () => {
    const { default: nextConfig } = await import('../../../next.config.js');
    const response = await unstable_getResponseFromNextConfig({
      url: 'https://jov.ie/app/dashboard/releases/release_123/tasks?tab=checklist',
      nextConfig: { redirects: nextConfig.redirects },
    });

    expect(response.status).toBe(307);
    expect(getRedirectUrl(response)).toBe(
      'https://jov.ie/app/releases/release_123/tasks?tab=checklist'
    );
  });

  it('retains repeated filters in the redirect query', async () => {
    const { default: nextConfig } = await import('../../../next.config.js');
    const redirects = (await nextConfig.redirects()) as RedirectRule[];
    const rule = redirects.find(
      redirect => redirect.source === APP_ROUTES.DASHBOARD_RELEASES
    );
    if (!rule) throw new Error('Legacy releases redirect is missing');

    const { parsedDestination } = prepareDestination({
      appendParamsToQuery: false,
      destination: rule.destination,
      params: {},
      query: { status: ['draft', 'scheduled'], q: 'A&B', view: 'audio' },
    });

    expect(parsedDestination.query).toEqual({
      status: ['draft', 'scheduled'],
      q: 'A&B',
      view: 'releases',
    });
  });

  it('keeps contacts and tour aliases out of static redirects', async () => {
    const nextConfigModule = await import('../../../next.config.js');
    const nextConfig = nextConfigModule.default ?? nextConfigModule;
    const redirects = (await nextConfig.redirects()) as RedirectRule[];

    expect(
      redirects
        .map(redirect => redirect.source)
        .filter(source =>
          [
            '/app/profile',
            APP_ROUTES.DASHBOARD_LINKS,
            APP_ROUTES.DASHBOARD_PROFILE,
            APP_ROUTES.DASHBOARD_TIPPING,
            '/app/tipping',
            APP_ROUTES.CONTACTS,
            APP_ROUTES.DASHBOARD_CONTACTS,
            '/app/contact',
            APP_ROUTES.TOUR_DATES,
            APP_ROUTES.DASHBOARD_TOUR_DATES,
          ].includes(source)
        )
    ).toEqual([]);
  });

  it('routes legacy contact aliases through shell pages to contact settings', () => {
    for (const Page of [ContactPage, DashboardContactsPage]) {
      expect(() => Page()).toThrow(`REDIRECT:${APP_ROUTES.SETTINGS_CONTACTS}`);
    }

    expect(redirectMock).toHaveBeenCalledTimes(2);
  });

  it('routes the legacy dashboard tour alias to the canonical entity surface', () => {
    expect(() => DashboardTourDatesPage()).toThrow(
      `REDIRECT:${APP_ROUTES.TOUR_DATES}`
    );

    expect(redirectMock).toHaveBeenCalledTimes(1);
  });

  it('routes profile aliases through shell pages to the chat profile panel', () => {
    for (const Page of [CanonicalProfilePage, DashboardProfilePage]) {
      expect(() => Page()).toThrow(`REDIRECT:${APP_ROUTES.CHAT_PROFILE_PANEL}`);
    }

    expect(redirectMock).toHaveBeenCalledTimes(2);
  });

  it('routes the legacy dashboard links alias to the canonical Links workspace', () => {
    expect(() => DashboardLinksPage()).toThrow(`REDIRECT:${APP_ROUTES.LINKS}`);

    expect(redirectMock).toHaveBeenCalledTimes(1);
  });

  it('routes tipping aliases through shell pages to artist pay settings', () => {
    expect(DashboardTippingPage).toBe(CanonicalTippingPage);

    for (const Page of [CanonicalTippingPage, DashboardTippingPage]) {
      expect(() => Page()).toThrow(
        `REDIRECT:${APP_ROUTES.SETTINGS_PROFILE}?tab=earn#pay`
      );
    }

    expect(redirectMock).toHaveBeenCalledTimes(2);
    const destination = new URL(
      redirectMock.mock.calls[0]?.[0] ?? '',
      'https://jov.ie'
    );
    expect(destination.pathname).toBe(APP_ROUTES.SETTINGS_PROFILE);
    expect(destination.searchParams.get('tab')).toBe('earn');
    expect(destination.hash).toBe('#pay');
  });

  it('routes the legacy dashboard audience alias to the Contacts audience tab', () => {
    expect(() => LegacyDashboardAudiencePage()).toThrow(
      `REDIRECT:${APP_ROUTES.CONTACTS_AUDIENCE}`
    );

    expect(redirectMock).toHaveBeenCalledTimes(1);
  });

  it('routes legacy dashboard chat through the shell and preserves query params', async () => {
    await expect(
      DashboardChatPage({
        searchParams: Promise.resolve({
          skill: 'feedback',
          tag: ['one', 'two'],
        }),
      })
    ).rejects.toThrow('REDIRECT:/app/chat?skill=feedback&tag=one&tag=two');

    expect(redirectMock).toHaveBeenCalledTimes(1);
  });
});

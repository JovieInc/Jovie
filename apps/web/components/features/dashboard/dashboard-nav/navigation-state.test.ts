import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  audienceNavItem,
  homeNavItem,
  libraryNavItem,
  linksNavItem,
  presenceNavItem,
} from './config';
import {
  getNavigationLinkProps,
  getRailNavigation,
  INBOX_NAVIGATION_ITEM_ID,
  isNavigationItemActive,
  isNavigationItemHighlighted,
} from './navigation-state';

describe('Inbox navigation identity', () => {
  it('keeps the header bell and the retired rail row on the warm-probe id', () => {
    expect(INBOX_NAVIGATION_ITEM_ID).toBe('home');
    expect(INBOX_NAVIGATION_ITEM_ID).toBe(homeNavItem.id);
  });
});

describe('isNavigationItemActive', () => {
  it('keeps Home scoped to the shell root', () => {
    const params = new URLSearchParams();

    expect(
      isNavigationItemActive(homeNavItem, APP_ROUTES.DASHBOARD, params)
    ).toBe(true);
    expect(isNavigationItemActive(homeNavItem, APP_ROUTES.CHAT, params)).toBe(
      false
    );
  });

  it('matches Links only when the identity panel is open', () => {
    expect(
      isNavigationItemActive(
        linksNavItem,
        APP_ROUTES.CHAT,
        new URLSearchParams()
      )
    ).toBe(false);
    expect(
      isNavigationItemActive(
        linksNavItem,
        APP_ROUTES.CHAT,
        new URLSearchParams('panel=profile')
      )
    ).toBe(true);
  });

  it('keeps Audience selected across Contacts, Audience and Insights', () => {
    for (const route of [
      APP_ROUTES.CONTACTS,
      APP_ROUTES.AUDIENCE,
      APP_ROUTES.INSIGHTS,
      APP_ROUTES.DASHBOARD_CONTACTS,
      APP_ROUTES.DASHBOARD_AUDIENCE,
      APP_ROUTES.LEGACY_DASHBOARD_INSIGHTS,
      `${APP_ROUTES.CONTACTS}/`,
      `${APP_ROUTES.INSIGHTS}/priority/high`,
    ]) {
      for (const query of [
        '',
        'tab=contacts',
        'tab=audience&view=identified',
      ]) {
        expect(
          isNavigationItemActive(
            audienceNavItem,
            route,
            new URLSearchParams(query)
          ),
          `${route}?${query}`
        ).toBe(true);
      }
    }
  });

  it('does not select Audience for another workspace or a similar route prefix', () => {
    for (const route of [
      APP_ROUTES.LIBRARY,
      APP_ROUTES.SETTINGS_CONTACTS,
      `${APP_ROUTES.CONTACTS}-import`,
      `${APP_ROUTES.INSIGHTS}-archive`,
    ]) {
      expect(
        isNavigationItemActive(
          audienceNavItem,
          route,
          new URLSearchParams('tab=audience')
        )
      ).toBe(false);
    }
  });

  it('matches Presence throughout its workspace', () => {
    expect(
      isNavigationItemActive(
        presenceNavItem,
        `${APP_ROUTES.PRESENCE}/spotify`,
        new URLSearchParams()
      )
    ).toBe(true);
  });

  it('matches Work throughout canonical and compatible routes', () => {
    for (const route of [
      APP_ROUTES.LIBRARY,
      APP_ROUTES.LEGACY_DASHBOARD_LIBRARY,
      APP_ROUTES.RELEASES,
      APP_ROUTES.DASHBOARD_RELEASES,
    ]) {
      expect(
        isNavigationItemActive(
          libraryNavItem,
          `${route}/nested`,
          new URLSearchParams()
        )
      ).toBe(true);
    }
    for (const route of [
      APP_ROUTES.YOUTUBE_REVIVAL,
      APP_ROUTES.SETTINGS_CONNECTORS,
    ]) {
      expect(
        isNavigationItemActive(libraryNavItem, route, new URLSearchParams())
      ).toBe(false);
    }
  });
});

describe('getRailNavigation', () => {
  const items = [homeNavItem, presenceNavItem, libraryNavItem];

  it('drops only the Inbox row when the header bell owns the inbox', () => {
    expect(getRailNavigation(items, true)).toEqual([
      presenceNavItem,
      libraryNavItem,
    ]);
    expect(getRailNavigation(items, false)).toEqual(items);
  });
});

describe('isNavigationItemHighlighted', () => {
  it('paints the current page when nothing is pending', () => {
    expect(isNavigationItemHighlighted('home', true, undefined)).toBe(true);
    expect(isNavigationItemHighlighted('audience', false, undefined)).toBe(
      false
    );
  });

  it('moves the paint to the pending destination so one row is selected', () => {
    expect(isNavigationItemHighlighted('home', true, 'audience')).toBe(false);
    expect(isNavigationItemHighlighted('audience', false, 'audience')).toBe(
      true
    );
  });
});

describe('dashboard navigation links', () => {
  it('points a nested Work page back to the Work root without selecting Home', () => {
    const path = `${APP_ROUTES.LIBRARY}/release`;
    const search = new URLSearchParams();
    expect(getNavigationLinkProps(libraryNavItem, path, search)).toEqual({
      href: libraryNavItem.href,
      'aria-label': 'Work',
      'aria-current': 'page',
      'data-navigation-item-id': libraryNavItem.id,
    });
    expect(
      getNavigationLinkProps(homeNavItem, path, search)['aria-current']
    ).toBeUndefined();
  });
});

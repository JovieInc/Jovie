import { expect, type Page } from '@playwright/test';

/**
 * Phone Home order (JOV-17949): photo and name, one action row, the tab
 * strip, then the featured shelf. The cover matches the portrait and sits 20px from the
 * left; title and Listen sit beside it. Exactly one Jovie credit renders.
 */
export interface ProfileHomeOrderViolation {
  readonly code: string;
  readonly detail: string;
}

export interface ProfileHomeGeometry {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly header: Box | null;
  readonly tabs: Box | null;
  readonly card: Box | null;
  readonly art: Box | null;
  readonly title: Box | null;
  readonly action: Box | null;
  readonly next: Box | null;
  readonly credits: number;
}

type Box = {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
};

const EDGE_TOLERANCE_PX = 1;
const MAX_GAP_UNDER_CARD_PX = 32;

export async function readProfileHomeGeometry(
  page: Page
): Promise<ProfileHomeGeometry> {
  return page.evaluate(() => {
    const visible = (element: Element | null): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const box = (selector: string, scope: ParentNode = document) => {
      const element = Array.from(scope.querySelectorAll(selector)).find(
        visible
      );
      if (!element) return null;
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return {
        top: Math.round(top),
        bottom: Math.round(bottom),
        left: Math.round(left),
        right: Math.round(right),
      };
    };
    const card = document.querySelector(
      '[data-testid="profile-featured-shelf"]'
    );
    const scope = card ?? document;
    const next = card?.nextElementSibling
      ? box(
          '[data-testid="profile-home-more-releases"], [data-testid="profile-featured-shelf"] + *, [data-testid="profile-primary-tab-releases"]'
        )
      : null;
    const creditSelectors = [
      '[data-testid="profile-jovie-branding"]',
      '[data-testid="profile-proof-claim-bar"]',
    ];
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      header: box('[data-testid="profile-identity-header"]'),
      tabs: box('[data-testid="profile-tab-bar"]'),
      card: card ? box('[data-testid="profile-featured-shelf"]') : null,
      art: card
        ? box('[data-testid="profile-featured-shelf-cover"]', scope)
        : null,
      title: card
        ? box('[data-testid="profile-featured-shelf-title"]', scope)
        : null,
      action: card
        ? box('[data-testid="profile-featured-shelf-listen"]', scope)
        : null,
      next:
        next ??
        box(
          '[data-testid="profile-jovie-branding"], [data-testid="profile-proof-claim-bar"]'
        ),
      credits: creditSelectors.filter(selector =>
        Array.from(document.querySelectorAll(selector)).some(visible)
      ).length,
    };
  });
}

export function auditProfileHomeOrder(
  geometry: ProfileHomeGeometry
): readonly ProfileHomeOrderViolation[] {
  const violations: ProfileHomeOrderViolation[] = [];
  const add = (code: string, detail: string) =>
    violations.push({ code, detail: `${detail} ${JSON.stringify(geometry)}` });
  const { header, tabs, card, art, title, action, next } = geometry;

  if (!tabs) {
    add('tabs_missing', 'the profile tab strip did not render');
    return violations;
  }
  if (header && tabs.top < header.bottom - EDGE_TOLERANCE_PX) {
    add('tabs_above_header', 'the tabs render above the identity header');
  }
  if (tabs.top > geometry.viewportHeight / 2) {
    add('tabs_docked_low', 'the tabs sit in the lower half like a bottom dock');
  }
  if (card && tabs.bottom > card.top + EDGE_TOLERANCE_PX) {
    add('tabs_below_card', 'the tabs must sit above the featured card');
  }
  if (card && art && title && action) {
    const artWidth = art.right - art.left;
    const artHeight = art.bottom - art.top;
    const size =
      geometry.viewportWidth < 360
        ? 96
        : Math.min(120, geometry.viewportWidth - 260);
    if (Math.abs(artWidth - size) > 1 || Math.abs(artHeight - size) > 1) {
      add('shelf_cover_size', `the shelf cover must be ${size} by ${size}`);
    }
    if (Math.abs(art.left - 20) > 2) {
      add('shelf_cover_inset', 'the shelf cover must sit 20px from the left');
    }
    if (title.left < art.right - EDGE_TOLERANCE_PX) {
      add('shelf_title_beside_cover', 'the title sits beside the cover');
    }
    if (Math.abs(action.bottom + title.top - art.top - art.bottom) > 2) {
      add(
        'shelf_listen_align',
        'The title and Listen must be centered beside the cover'
      );
    }
    const listenHeight = action.bottom - action.top;
    if (Math.abs(listenHeight - 36) > 1) {
      add('shelf_listen_height', 'Listen must be 36px tall');
    }
  }
  if (card && !art && title && action) {
    if (
      Math.abs(title.left - 20) > 1 ||
      Math.abs(title.right - (geometry.viewportWidth - 20)) > 1
    ) {
      add(
        'shelf_title_full_width',
        'without artwork the copy takes the full width'
      );
    }
    if (
      Math.abs(action.left - title.left) > 1 ||
      Math.abs(action.right - action.left - 124) > 1
    ) {
      add(
        'shelf_listen_align',
        'without artwork Listen stays aligned with the title'
      );
    }
  }
  if (card && next && next.top - card.bottom > MAX_GAP_UNDER_CARD_PX) {
    add(
      'dead_band_under_card',
      `the next item starts ${next.top - card.bottom}px under the card`
    );
  }
  if (geometry.credits !== 1) {
    add(
      'jovie_credit_count',
      `expected exactly one Jovie credit, saw ${geometry.credits}`
    );
  }
  return violations;
}

type VerticalBox = { readonly top: number; readonly bottom: number };

/**
 * JOV-17936 / JOV-17949: identity, then the tab strip, then the featured
 * shelf, each following the last without a spacer.
 */
export function expectTabsBetweenIdentityAndRail(
  metrics: { readonly nav: VerticalBox | null },
  identity: VerticalBox,
  homeRail: VerticalBox,
  label = 'compact'
) {
  const tabs = metrics.nav;
  expect(tabs, `${label} tab strip is required`).not.toBeNull();
  if (!tabs) return;
  expect(
    tabs.top - identity.bottom,
    `${label} tabs should follow the identity without a spacer`
  ).toBeGreaterThanOrEqual(-1);
  expect(
    tabs.top - identity.bottom,
    `${label} tabs should stay close to the identity`
  ).toBeLessThanOrEqual(8);
  expect(
    homeRail.top - tabs.bottom,
    `${label} featured shelf should follow the tabs without a spacer`
  ).toBeGreaterThanOrEqual(-1);
  expect(
    homeRail.top - tabs.bottom,
    `${label} featured shelf should stay close to the tabs`
  ).toBeLessThanOrEqual(8);
}

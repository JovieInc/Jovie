import type { Page } from '@playwright/test';

export type ReleaseCardLayout = {
  readonly pac: {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
    readonly width: number;
    readonly height: number;
  };
  readonly pacBox: { readonly width: number; readonly height: number };
  readonly pacIsFeatured: boolean;
  readonly carouselPresent: boolean;
  readonly rail: { readonly left: number; readonly right: number };
  readonly pacCopyFits: boolean;
  readonly tabBar: { readonly top: number } | null;
  readonly hero: ReleaseCardLayout['pac'] | null;
  readonly portrait: { readonly width: number; readonly height: number } | null;
};

export async function collectMockHomeReleaseCardLayout(
  page: Page
): Promise<ReleaseCardLayout> {
  return page.evaluate(() => {
    const rail = document.querySelector<HTMLElement>(
      '[data-testid="profile-home-rail"]'
    );
    const carousel = document.querySelector<HTMLElement>(
      '[data-testid="profile-home-carousel"]'
    );
    const pac = document.querySelector<HTMLElement>(
      '[data-testid="profile-featured-shelf"]'
    );
    const hero = document.querySelector<HTMLElement>(
      '[data-testid="profile-identity-header"]'
    );
    const portrait = document.querySelector<HTMLElement>(
      '[data-testid="profile-identity-portrait"]'
    );
    const tabBar = document.querySelector<HTMLElement>(
      '[data-testid="profile-tab-bar"]'
    );

    if (!rail || !pac) {
      throw new Error('Mock-home featured shelf target missing');
    }

    const rect = (element: Element) => {
      const box = element.getBoundingClientRect();
      return {
        top: box.top,
        bottom: box.bottom,
        left: box.left,
        right: box.right,
        width: box.width,
        height: box.height,
      };
    };

    const railRect = rail.getBoundingClientRect();
    const title = pac.querySelector<HTMLElement>(
      '[data-testid="profile-featured-shelf-title"]'
    );

    return {
      pac: rect(pac),
      pacBox: { width: pac.offsetWidth, height: pac.offsetHeight },
      pacIsFeatured: Boolean(title) && rail.contains(pac),
      carouselPresent: carousel !== null,
      rail: {
        left: railRect.left,
        right: railRect.right,
      },
      pacCopyFits: title
        ? title.scrollWidth <= title.clientWidth + 1 ||
          getComputedStyle(title).overflowWrap === 'anywhere'
        : false,
      tabBar: tabBar ? { top: tabBar.getBoundingClientRect().top } : null,
      hero: hero ? rect(hero) : null,
      portrait: portrait
        ? {
            width: portrait.getBoundingClientRect().width,
            height: portrait.getBoundingClientRect().height,
          }
        : null,
    };
  });
}

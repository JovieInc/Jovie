import { expect, type Page } from '@playwright/test';

// JOV-8017: exercise the actual shared composition, including CSS and footer.
export async function holdSidebarTransition(
  page: Page,
  action: 'Collapse sidebar' | 'Expand sidebar',
  keyboard = false
) {
  const rail = page.locator('#shell-left-rail');
  await rail.evaluate(element => {
    const observer = new MutationObserver(() => {
      observer.disconnect();
      for (const animation of element.getAnimations({ subtree: true })) {
        if (
          !(animation instanceof CSSTransition) ||
          animation.transitionProperty !== 'width'
        )
          continue;
        animation.pause();
        animation.currentTime =
          Number(animation.effect?.getComputedTiming().duration) / 2;
      }
    });
    observer.observe(element, {
      attributes: true,
      attributeFilter: ['data-rail-pinned'],
    });
  });
  const toggle = page.getByRole('button', { name: action, exact: true });
  if (keyboard) await toggle.press('Enter');
  else await toggle.click();
  await expect(rail).toHaveAttribute(
    'data-rail-pinned',
    action === 'Collapse sidebar' ? 'false' : 'true'
  );
  const snapshot = await readSidebarAnchors(page);
  if (!keyboard) await resumeSidebarTransition(page);
  return snapshot;
}

export async function resumeSidebarTransition(page: Page) {
  await page.locator('#shell-left-rail').evaluate(element => {
    for (const animation of element.getAnimations({ subtree: true })) {
      if (
        animation instanceof CSSTransition &&
        animation.transitionProperty === 'width' &&
        animation.playState === 'paused'
      )
        animation.play();
    }
  });
}

export async function readSidebarAnchors(page: Page) {
  return page.evaluate(() => {
    const rail = document.querySelector('[data-shell-rail-motion="left"]');
    const brand = rail?.querySelector<HTMLElement>(
      '.sidebar-footer-mark, [data-sidebar-o-presence] [data-brand-variant]'
    );
    const header = rail?.querySelector('[data-sidebar="header"]');
    const footer = rail?.querySelector(
      '[data-sidebar-footer-row], [data-sidebar-o-presence]'
    );
    const account = footer?.querySelector('button, a');
    if (!rail || !brand || !header || !footer || !account)
      throw new Error('Incomplete composed sidebar');
    let opacity = 1;
    let painted = true;
    const brandBox = brand.getBoundingClientRect();
    for (let node: Element | null = brand; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      opacity *= Number(style.opacity);
      painted &&= style.visibility !== 'hidden' && style.display !== 'none';
      if (['hidden', 'clip'].includes(style.overflowX)) {
        const box = node.getBoundingClientRect();
        painted &&=
          brandBox.left >= box.left - 1 && brandBox.right <= box.right + 1;
      }
    }
    const rows = Array.from(
      rail.querySelectorAll<HTMLElement>(
        'nav [data-navigation-item-id]:not([data-navigation-item-id="chat"])'
      )
    ).map(row => {
      const id = row.dataset.navigationItemId;
      if (!id) throw new Error('Sidebar navigation row has no item ID');
      const box = row.getBoundingClientRect();
      const icon = row.querySelector('svg')?.getBoundingClientRect();
      return {
        id,
        top: box.top,
        height: box.height,
        iconY: icon ? icon.top + icon.height / 2 : null,
      };
    });
    const accountBox = account.getBoundingClientRect();
    return {
      railWidth: rail.getBoundingClientRect().width,
      brandY: brandBox.top + brandBox.height / 2,
      // The account avatar intentionally rests at 38% opacity. Ancestor staging
      // must never fade it below that visible resting treatment.
      brandPainted: painted && opacity >= 0.37 && brandBox.width > 0,
      headerBottom: header.getBoundingClientRect().bottom,
      footerTop: footer.getBoundingClientRect().top,
      accountTop: accountBox.top,
      accountY: accountBox.top + accountBox.height / 2,
      rows,
    };
  });
}

export function expectStableSidebar(
  before: Awaited<ReturnType<typeof readSidebarAnchors>>,
  after: Awaited<ReturnType<typeof readSidebarAnchors>>
) {
  expect(
    after.brandPainted,
    'canonical logo remains painted and unclipped'
  ).toBe(true);
  for (const key of [
    'brandY',
    'headerBottom',
    'footerTop',
    'accountTop',
    'accountY',
  ] as const) {
    expect(
      Math.abs(after[key] - before[key]),
      `${key} retains its vertical anchor`
    ).toBeLessThanOrEqual(1);
  }
  expect(after.rows.map(row => row.id)).toEqual(before.rows.map(row => row.id));
  for (let i = 0; i < before.rows.length; i++) {
    const first = before.rows[i];
    const last = after.rows[i];
    expect(
      Math.abs(last.top - first.top),
      `${first.id} row top`
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(last.height - first.height),
      `${first.id} row height`
    ).toBeLessThanOrEqual(1);
    if (first.iconY !== null && last.iconY !== null)
      expect(
        Math.abs(last.iconY - first.iconY),
        `${first.id} icon center`
      ).toBeLessThanOrEqual(1);
  }
}

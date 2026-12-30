import { expect, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellLayout,
} from './utils/shell-navigation';
import {
  expectStableSidebar,
  readSidebarAnchors,
} from './utils/sidebar-anchors';

configureShellNavigation('no-preference');

test.use({ viewport: { width: 1126, height: 798 } });

test('demo restores its command allocation after fully hiding navigation', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=organisms-unifiedsidebar--demo&viewMode=story'
  );
  const nav = page.getByRole('navigation', { name: 'Dashboard Navigation' });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  const command = page
    .locator('[data-sidebar-search-row="global"]')
    .getByRole('button', { name: /Search Jovie$/ });
  await expect(command).toBeVisible();
  await waitForShellLayout(page);
  const before = await command.boundingBox();
  await page
    .getByRole('button', { name: 'Collapse sidebar', exact: true })
    .click();
  await expect(page.locator('#shell-left-rail')).toHaveAttribute(
    'data-rail-phase',
    'closed'
  );
  await waitForShellLayout(page);
  await expect(command).toBeHidden();
  await expect(nav).toBeHidden();
  await expect(page.locator('#shell-left-rail')).toHaveAttribute('inert', '');
  await page
    .getByRole('button', { name: 'Expand sidebar', exact: true })
    .click();
  await expect(command).toBeVisible();
  await waitForShellLayout(page);
  const after = await command.boundingBox();
  expect(after!.y).toBe(before!.y);
  expect(after!.height).toBe(before!.height);
  const rail = await page
    .locator('[data-shell-rail-motion="left"]')
    .boundingBox();
  expect(after!.x).toBeGreaterThanOrEqual(rail!.x);
  expect(after!.x + after!.width).toBeLessThanOrEqual(rail!.x + rail!.width);
  await expect(
    page.locator('[data-sidebar-search-slot] > [inert]')
  ).toHaveCount(0);
  await expect(
    nav.getByRole('link', { name: 'Home', exact: true })
  ).toHaveCount(1);
});

for (const theme of ['dark', 'light']) {
  test(`canonical sidebar keeps geometry and keyboard actions in ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript(
      value => localStorage.setItem('jovie-theme-storybook', value),
      theme
    );
    await page.goto(
      '/iframe.html?id=organisms-unifiedsidebar--dashboard&viewMode=story',
      { waitUntil: 'domcontentloaded' }
    );
    const nav = page.getByRole('navigation', { name: 'Dashboard Navigation' });
    await expect(nav).toBeVisible({ timeout: 60_000 });
    const footer = page.locator('[data-sidebar="footer"]');
    const before = await footer.boundingBox();
    expect(before).not.toBeNull();
    expect(before!.y + before!.height).toBeCloseTo(
      page.viewportSize()!.height,
      1
    );
    await expect(nav.locator('[data-navigation-item-id="home"]')).toHaveCount(
      1
    );
    const work = nav
      .getByRole('link', { name: 'Work', exact: true })
      .and(page.locator('[data-navigation-item-id="library"]'));
    const row = await work.boundingBox();
    expect(row!.height).toBe(28);
    const create = nav.getByRole('link', { name: 'Chat', exact: true });
    await expect(create).toHaveCount(1);
    await expect(create).toHaveAttribute('href', '/app/chat');
    expect((await create.boundingBox())!.height).toBe(row!.height);
    await create.focus();
    await expect(create).toBeFocused();
    await create.press('ArrowRight');
    const history = page.getByRole('dialog', { name: 'Recent Chats' });
    await expect(
      history.getByRole('link', { name: 'All chats' })
    ).toHaveAttribute('href', '/app/chats');
    await history.press('Escape');
    await expect(create).toBeFocused();
    expect(await footer.boundingBox()).toEqual(before);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
    await page.screenshot({
      path: testInfo.outputPath(`canonical-sidebar-${theme}.png`),
    });
  });
}

for (const product of [
  'dashboard',
  'operator',
  'admin-dashboard',
  'admin-operator',
] as const) {
  for (const theme of ['dark', 'light'] as const) {
    test(`${product} keeps logo and vertical anchors through rail intent in ${theme}`, async ({
      page,
    }, testInfo) => {
      await page.addInitScript(value => {
        localStorage.setItem('jovie-theme-storybook', value);
        (
          window as Window & {
            __shellMotionMatchMedia?: typeof window.matchMedia;
          }
        ).__shellMotionMatchMedia = window.matchMedia.bind(window);
      }, theme);
      await page.goto(
        `/iframe.html?id=organisms-unifiedsidebar--${product}&viewMode=story`
      );
      const nav = page.getByRole('navigation', {
        name: product.endsWith('operator')
          ? 'OV Navigation'
          : 'Dashboard Navigation',
      });
      await expect(nav).toBeVisible({ timeout: 60_000 });
      await page.evaluate(() => document.fonts.ready);
      if (product.endsWith('operator'))
        await expect(
          page.getByRole('button', { name: 'New List', exact: true })
        ).toBeVisible();
      // This spec checks motion, so restore the real media query and remove only
      // Storybook's snapshot-freezing style. Product motion remains untouched.
      await page.evaluate(() => {
        document.querySelector('[data-jovie-storybook-fixtures]')?.remove();
        const original = (
          window as Window & {
            __shellMotionMatchMedia?: typeof window.matchMedia;
          }
        ).__shellMotionMatchMedia;
        if (original) window.matchMedia = original;
      });
      const expanded = await readSidebarAnchors(page);
      expect(expanded.brandPainted).toBe(true);
      if (product.endsWith('operator')) {
        expect(expanded.rows.length).toBeGreaterThan(3);
      } else {
        expect(expanded.rows.map(row => row.id)).toEqual(
          expect.arrayContaining(['home', 'library', 'audience'])
        );
      }
      const captures = [expanded];
      for (let cycle = 0; cycle < 10; cycle++) {
        const rail = page.locator('#shell-left-rail');
        await page
          .getByRole('button', { name: 'Collapse sidebar', exact: true })
          .click();
        await expect(rail).toHaveCSS('width', '0px');
        await expect(rail).toHaveAttribute('inert', '');
        await waitForShellLayout(page);
        await expect(nav).toBeHidden();
        await page
          .getByRole('button', { name: 'Expand sidebar', exact: true })
          .click();
        // The sidebar slides in as one piece; read it where it comes to rest.
        await expect(rail).toHaveAttribute('data-rail-phase', 'open');
        await waitForShellLayout(page);
        const opening = await readSidebarAnchors(page);
        expect(opening.railWidth).toBe(expanded.railWidth);
        captures.push(opening);
        expectStableSidebar(expanded, opening);
        if (cycle === 0 && product.endsWith('operator')) {
          const groups = page.getByTestId('operator-lists-nav');
          for (const name of ['Collab list', 'Press', 'Favorites']) {
            const link = groups.getByRole('link', { name, exact: true });
            await expect(link).toBeVisible();
            await expect(link).toHaveAttribute('href', /\/app\/ov\/lists\//);
          }
          const geometry = await page.evaluate(() => {
            const reference = document
              .querySelector(
                '[data-testid="ov-shell-nav"] [data-navigation-item-id] svg'
              )!
              .getBoundingClientRect();
            return Array.from(
              document.querySelectorAll(
                '[data-testid="operator-lists-nav"] a, [data-testid="operator-lists-nav"] button'
              )
            ).map(element => {
              const box = element.getBoundingClientRect();
              const icon = element
                .querySelector('svg')!
                .getBoundingClientRect();
              return {
                label: element.getAttribute('aria-label'),
                center: icon.x + icon.width / 2,
                reference: reference.x + reference.width / 2,
                referenceWidth: reference.width,
                contained: icon.x >= box.x && icon.right <= box.right,
                width: icon.width,
                height: box.height,
              };
            });
          });
          expect(geometry).toHaveLength(4);
          for (const row of geometry) {
            expect(
              Math.abs(row.center - row.reference),
              row.label!
            ).toBeLessThanOrEqual(1);
            expect(row.contained, row.label!).toBe(true);
            expect(row.width).toBe(row.referenceWidth);
            expect(row.height).toBe(28);
          }
          const navigationScrollTop = await nav.evaluate(
            element => element.parentElement!.scrollTop
          );
          const favorite = groups.getByRole('link', {
            name: 'Favorites',
            exact: true,
          });
          await favorite.hover();
          await expect(
            page.getByRole('tooltip').and(page.locator('[data-state$="-open"]'))
          ).toContainText('Favorites');
          await expect(
            page.getByRole('button', { name: 'Collapse sidebar', exact: true })
          ).toHaveAttribute('aria-expanded', 'true');
          // Tooltip intent scrolls the lower group into view. Restore the
          // captured viewport before comparing the original motion anchors.
          await nav.evaluate((element, scrollTop) => {
            element.parentElement!.scrollTop = scrollTop;
          }, navigationScrollTop);
        }
        await waitForShellLayout(page);
        expectStableSidebar(expanded, await readSidebarAnchors(page));
      }
      await page
        .getByRole('button', { name: 'Collapse sidebar', exact: true })
        .press('Enter');
      await expect(nav).toBeHidden();
      await page
        .getByRole('button', { name: 'Expand sidebar', exact: true })
        .press('Enter');
      await expect(page.locator('#shell-left-rail')).toHaveAttribute(
        'data-rail-pinned',
        'true'
      );
      await waitForShellLayout(page);
      expectStableSidebar(expanded, await readSidebarAnchors(page));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page
        .getByRole('button', { name: 'Collapse sidebar', exact: true })
        .click();
      await expect(nav).toBeHidden();
      await page
        .getByRole('button', { name: 'Expand sidebar', exact: true })
        .click();
      await page.setViewportSize({ width: 1030, height: 600 });
      const short = await readSidebarAnchors(page);
      await page
        .getByRole('button', { name: 'Collapse sidebar', exact: true })
        .click();
      await expect(nav).toBeHidden();
      await page
        .getByRole('button', { name: 'Expand sidebar', exact: true })
        .click();
      expectStableSidebar(short, await readSidebarAnchors(page));
      await page
        .getByRole('button', { name: 'Collapse sidebar', exact: true })
        .click();
      await testInfo.attach('sidebar-anchors.json', {
        body: JSON.stringify(captures),
        contentType: 'application/json',
      });
      await page.screenshot({
        path: testInfo.outputPath(`${product}-${theme}-collapsed.png`),
      });
    });
  }
}

// JOV-7878: certify the action in the actual frame, header, rail and footer.
for (const history of ['composed-history', 'composed-empty-history']) {
  for (const theme of ['dark', 'light']) {
    test(`${history} has one compact creation action across rail modes in ${theme}`, async ({
      page,
    }, testInfo) => {
      await page.addInitScript(
        value => localStorage.setItem('jovie-theme-storybook', value),
        theme
      );
      await page.goto(
        `/iframe.html?id=organisms-unifiedsidebar--${history}&viewMode=story`
      );
      const nav = page.getByRole('navigation', {
        name: 'Dashboard Navigation',
      });
      await expect(nav).toBeVisible({ timeout: 60_000 });
      const create = nav.getByRole('link', { name: 'Chat', exact: true });
      const draft = page.getByRole('textbox', { name: 'Campaign Draft' });
      await draft.fill('Preserve this campaign draft');
      await draft.evaluate(element => {
        element.dataset.mountReceipt = 'original';
      });
      const expanded = await readSidebarAnchors(page);
      const headingAction = nav.locator('[data-navigation-item-id="chat"]');
      await expect(headingAction).toHaveCount(1);
      await expect(create).toHaveCount(1);
      await expect(create).toContainText('Chat');
      await expect(nav.locator('[data-sidebar-search-slot]')).toHaveCount(0);
      await expect(
        nav.getByRole('button', { name: 'Filter Unread Chats' })
      ).toHaveCount(0);
      await create.press('ArrowRight');
      const historyPanel = page.getByRole('dialog', { name: 'Recent Chats' });
      await expect(historyPanel).toBeVisible();
      if (history === 'composed-history') {
        await expect(
          historyPanel.getByRole('link', { name: 'All chats' })
        ).toHaveAttribute('href', '/app/chats');
      } else {
        await expect(historyPanel.getByText('No chats yet')).toBeVisible();
      }
      await historyPanel.press('Escape');
      const box = await create.boundingBox();
      const work = nav.locator('[data-navigation-item-id="library"]');
      expect(box!.height).toBe((await work.boundingBox())!.height);
      await page.screenshot({
        path: testInfo.outputPath(`${history}-${theme}-expanded.png`),
      });
      // Observe the real link's keyboard/pointer activations without leaving
      // Storybook. Production href and pending acknowledgment stay intact.
      await nav.evaluate(element => {
        element.dataset.creationCount = '0';
        element.addEventListener(
          'click',
          event => {
            const target = event.target as Element;
            if (target.closest('[data-navigation-item-id="chat"]')) {
              event.preventDefault();
              element.dataset.creationCount = String(
                Number(element.dataset.creationCount) + 1
              );
            }
          },
          true
        );
      });
      for (let cycle = 0; cycle < 10; cycle++) {
        await create.focus();
        await expect(create).toBeFocused();
        if (cycle % 2) await create.click();
        else await create.press('Enter');
        await expect(create).toHaveAttribute('data-navigation-pending', 'true');
        await page
          .getByRole('button', { name: 'Collapse sidebar', exact: true })
          .click();
        await expect(create).toBeHidden();
        await expect(nav).toBeHidden();
        if (cycle === 0)
          await page.screenshot({
            path: testInfo.outputPath(`${history}-${theme}-compact.png`),
          });
        await page
          .getByRole('button', { name: 'Expand sidebar', exact: true })
          .press('Enter');
        await expect(headingAction).toHaveCount(1);
        expectStableSidebar(expanded, await readSidebarAnchors(page));
        await expect(draft).toHaveValue('Preserve this campaign draft');
        await expect(draft).toHaveAttribute('data-mount-receipt', 'original');
      }
      await expect(nav).toHaveAttribute('data-creation-count', '10');
      await page
        .getByRole('button', { name: 'Collapse sidebar', exact: true })
        .click();
      await draft.focus();
      await page.mouse.move(900, 600);
      const content = page.locator('[data-app-shell-content-column]');
      const closedBounds = (await content.boundingBox())!;
      await page
        .getByRole('button', { name: 'Expand sidebar', exact: true })
        .hover();
      const pin = page.getByRole('button', {
        name: 'Expand sidebar',
        exact: true,
      });
      await expect(pin).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(() => content.boundingBox()).toEqual(closedBounds);
      await expect(create).toBeHidden();
      await expect(nav).toBeHidden();
      await pin.click();
      await expect(
        page.getByRole('button', { name: 'Collapse sidebar', exact: true })
      ).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(async () => (await content.boundingBox())!.x)
        .toBeGreaterThan(closedBounds.x);
      expectStableSidebar(expanded, await readSidebarAnchors(page));
      await page
        .getByRole('button', { name: 'Collapse sidebar', exact: true })
        .click();
      await draft.focus();
      await page.mouse.move(900, 600);
      await expect(
        page.getByRole('button', { name: 'Expand sidebar', exact: true })
      ).toBeVisible();
      await expect(headingAction).toBeHidden();
      await expect(draft).toHaveValue('Preserve this campaign draft');
    });
  }
}

test('mobile history keeps direct creation access in a short drawer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 568 });
  await page.goto(
    '/iframe.html?id=organisms-unifiedsidebar--dashboard&viewMode=story'
  );
  const nav = page.getByRole('navigation', { name: 'Dashboard Navigation' });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  const presence = page
    .locator('[data-sidebar-o-presence]')
    .filter({ visible: true });
  const create = presence.getByRole('button', {
    name: 'Open Composer',
    exact: true,
  });
  await expect(create).toHaveCount(1);
  await expect(presence.locator('[data-sidebar-o-update]')).toHaveAttribute(
    'href',
    '/app/chat'
  );
  await expect(nav.getByRole('button', { name: 'Chat History' })).toBeVisible();
  await create.focus();
  await expect(create).toBeFocused();
  const box = await create.boundingBox();
  expect(box!.y).toBeGreaterThan(0);
  expect(box!.y + box!.height).toBeLessThan(568);
  const target = await create.evaluate(element =>
    Number.parseFloat(getComputedStyle(element, '::before').height)
  );
  expect(target).toBeGreaterThanOrEqual(44);
  await create.press('Enter');
  const close = presence.getByRole('button', { name: 'Close Composer' });
  await expect(close).toHaveAttribute('aria-expanded', 'true');
  await close.press('Enter');
  await expect(create).toHaveAttribute('aria-expanded', 'false');
  await page.screenshot({
    path: testInfo.outputPath('mobile-history-short.png'),
  });
});

test.describe('touch sidebar controls', () => {
  test.use({ hasTouch: true });
  test('tap opens a collapsed sidebar and reveals list creation', async ({
    page,
  }, testInfo) => {
    await page.goto(
      '/iframe.html?id=organisms-unifiedsidebar--admin-operator&viewMode=story'
    );
    const close = page.getByRole('button', {
      name: 'Collapse sidebar',
      exact: true,
    });
    await expect(close).toBeVisible({ timeout: 60_000 });
    await close.tap();
    const open = page.getByRole('button', {
      name: 'Expand sidebar',
      exact: true,
    });
    await expect(open).toHaveAttribute('aria-pressed', 'false');
    await open.tap();
    await expect(close).toHaveAttribute('aria-pressed', 'true');
    await close.tap();
    await expect(
      page.getByRole('button', { name: 'New List', exact: true })
    ).toBeHidden();
    await open.tap();
    await page.getByRole('button', { name: 'New List', exact: true }).tap();
    await expect(close).toHaveAttribute('aria-pressed', 'true');
    const name = page.getByRole('textbox', { name: 'New List Name' });
    await expect(name).toBeFocused();
    await name.fill('Tour collaborators');
    await page.screenshot({ path: testInfo.outputPath('touch-new-list.png') });
  });
});

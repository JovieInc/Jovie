import { expect, test } from './setup';
import { inspectRouteDom } from './utils/route-dom-detector';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({
  colorScheme: 'dark',
  storageState: { cookies: [], origins: [] },
});

test('keeps one Product story on the shared spine and swaps the real release preview', async ({
  page,
}) => {
  await page.goto('/product', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);
  const hero = page.getByTestId('marketing-section-hero');
  const proof = page.getByTestId('marketing-section-feature-split');
  const explore = page.getByTestId('product-explore-links');
  const close = page.getByTestId('marketing-section-cta');
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [3440, 1440],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await expect(
      hero.getByRole('button', { name: 'Claim', exact: true })
    ).toBeVisible();
    const spine = await hero.locator('.public-container').boundingBox();
    expect(spine).not.toBeNull();
    const claim = await hero.getByTestId('product-claim-card').boundingBox();
    if (!spine || !claim) throw new Error('Missing Product claim geometry');
    expect(claim.x).toBeGreaterThanOrEqual(spine.x);
    expect(claim.x + claim.width).toBeLessThanOrEqual(spine.x + spine.width);
    for (const section of [hero, close]) {
      const gap = await section
        .getByText('jov.ie/', { exact: true })
        .evaluate(prefix => {
          const input = prefix.closest('form')?.querySelector('input');
          if (!input) throw new Error('Missing Product claim input');
          const style = getComputedStyle(input);
          const prefixText = document.createRange();
          prefixText.selectNodeContents(prefix);
          return (
            input.getBoundingClientRect().left +
            Number.parseFloat(style.paddingLeft) +
            Number.parseFloat(style.borderLeftWidth) -
            prefixText.getBoundingClientRect().right
          );
        });
      expect(
        Math.abs(gap),
        `${width}px claim prefix-to-input gap`
      ).toBeLessThanOrEqual(1);
    }
    const headingFits = await proof
      .getByRole('heading', { level: 2 })
      .evaluate(heading => heading.scrollHeight <= heading.clientHeight);
    expect(headingFits).toBe(true);
    for (const band of [proof, explore, close]) {
      const box = await band.locator('.public-container').first().boundingBox();
      expect(box?.x).toBe(spine?.x);
      expect(box?.width).toBe(spine?.width);
    }
    expect((await proof.boundingBox())?.y).toBeLessThan(height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(width);
    const routeDom = await inspectRouteDom(page, {
      surface: 'marketing',
      routePath: '/product',
    });
    expect(
      routeDom.findings.filter(
        finding =>
          finding.kind === 'axis-mixing' || finding.kind === 'clipped-heading'
      ),
      `${width}px Product text axis and heading ink`
    ).toEqual([]);
  }

  const preview = proof.getByTestId('product-release-preview');
  const before = preview.getByRole('tab', { name: 'Upcoming release' });
  const after = preview.getByRole('tab', { name: 'Out now' });
  const image = preview.getByRole('img');
  await expect(preview.getByRole('tab')).toHaveCount(2);
  await expect(before).toHaveAttribute('aria-selected', 'true');
  const first = await image.getAttribute('src');
  const tablistEndGap = await after.evaluate(tab => {
    const list = tab.closest('[role="tablist"]');
    if (!list) throw new Error('Release preview tab is outside its tablist');
    return (
      list.getBoundingClientRect().right - tab.getBoundingClientRect().right
    );
  });
  expect(tablistEndGap).toBeLessThanOrEqual(6);
  const previewHeight = (await preview.boundingBox())?.height;
  await expect(image).toHaveAttribute('alt', /upcoming release/);
  await before.press('ArrowRight');
  await expect(after).toBeFocused();
  await expect(after).toHaveAttribute('aria-selected', 'true');
  await expect(image).toHaveAttribute('alt', /each streaming service/);
  await expect(image).not.toHaveAttribute('src', first ?? '');
  expect((await preview.boundingBox())?.height).toBe(previewHeight);
  await after.press('ArrowLeft');
  await expect(before).toBeFocused();
  await expect(image).toHaveAttribute('src', first ?? '');

  const features = explore.getByRole('navigation', { name: 'Features' });
  await expect(features.getByRole('link')).toHaveCount(7);
  await expect(
    explore.getByRole('navigation', { name: 'More' }).getByRole('link')
  ).toHaveCount(6);
  await expect(
    close.getByRole('button', { name: 'Claim', exact: true })
  ).toHaveCount(1);
});

test('preserves the Product claim validation and start intent', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/handle/check?**', route =>
    route.fulfill({ json: { available: true } })
  );
  await page.route('**/start?**', route =>
    route.fulfill({ contentType: 'text/html', body: '<main>Start</main>' })
  );
  await page.goto('/product', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);

  const hero = page.getByTestId('marketing-section-hero');
  const input = hero.getByRole('textbox', { name: 'Choose Your Handle' });
  const claim = hero.getByRole('button', { name: 'Claim', exact: true });
  await input.fill('ab');
  await claim.click();
  await expect(input).toBeFocused();
  await expect(hero.getByTestId('product-handle-status')).toContainText(
    'Handle must be at least 3 characters'
  );
  await expect(page).toHaveURL(/\/product$/);

  await input.fill('fixture-artist');
  const request = page.waitForRequest(
    url => new URL(url.url()).pathname === '/start'
  );
  await claim.click();
  expect(new URL((await request).url()).searchParams.get('handle')).toBe(
    'fixture-artist'
  );
});

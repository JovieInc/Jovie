import { expect, test } from '../setup';
import { installPublicRouteMocks } from './public-surface-helpers';

export function registerPayClaimGeometryTest() {
  test('/pay keeps the final Claim button inside the compact viewport', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await installPublicRouteMocks(page);
    await page.goto('/pay');

    const section = page.getByTestId('marketing-section-cta');
    const claim = section.getByRole('button', { name: 'Claim', exact: true });
    await expect(claim).toBeVisible();
    await page.addStyleTag({
      content: `
        [data-testid="marketing-section-cta"] form::before {
          content: '';
          display: block;
          inline-size: 378px;
          max-inline-size: 100%;
        }
      `,
    });
    await claim.scrollIntoViewIfNeeded();

    const bounds = await claim.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        viewport: document.documentElement.clientWidth,
        rightHit: button.contains(
          document.elementFromPoint(rect.right - 3, rect.top + rect.height / 2)
        ),
      };
    });
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(bounds.viewport);
    expect(bounds.rightHit).toBe(true);
  });
}

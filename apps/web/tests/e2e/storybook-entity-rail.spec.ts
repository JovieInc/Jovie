import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test(
    'all registered rails keep the same tab position at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(
        '/iframe.html?id=molecules-drawer-entityrailview--geometry&viewMode=story'
      );
      const next = page.getByTestId('next-case');
      const count = Number(await next.getAttribute('data-total'));
      expect(count).toBeGreaterThan(0);
      for (let index = 0; index < count; index++) {
        const name = (await next.innerText()).replace(' ', '-');
        const rail = page.getByTestId(name);
        await expect(rail).toBeVisible();
        if (width === 390) await expect(rail).toHaveAttribute('role', 'dialog');
        await expect(
          rail.getByRole('button', { name: 'Close', exact: true })
        ).toBeVisible();
        const main = rail.locator('[data-slot=rail-main]');
        const target =
          name.endsWith('-single') || name.endsWith('-loading')
            ? main
            : rail.getByRole('tablist');
        await expect(target).toBeVisible();
        const offset = await target.evaluate(
          el =>
            el.getBoundingClientRect().top -
            (el.closest('[data-rail-phase]')?.getBoundingClientRect().top ?? 0)
        );
        expect(offset, name).toBe(218);
        if (index + 1 < count) {
          await next.dispatchEvent('click');
          await expect(rail).toHaveCount(0);
        }
      }
    }
  );
}

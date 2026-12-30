import { expect, type Locator, test } from '@playwright/test';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import { expectedPublicProfileLayout } from './profile-desktop-surface';
import { installPublicRouteMocks } from './public-surface-helpers';

async function expectCenterHit(control: Locator) {
  await expect(control).toBeVisible();
  await expect
    .poll(() =>
      control.evaluate(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return node.contains(
          document.elementFromPoint(x + width / 2, y + height / 2)
        );
      })
    )
    .toBe(true);
}

export function registerProfileUtilityAdmissionTests() {
  test.describe('public profile utilities', () => {
    test.use({ colorScheme: 'dark', reducedMotion: 'reduce' });

    for (const width of [390, 1440]) {
      test(`bare social icons at ${width}px`, async ({ page }) => {
        await page.setViewportSize({
          width,
          height: width === 390 ? 844 : 900,
        });
        await installPublicRouteMocks(page);
        await page.goto(
          '/renders/profile-admission?layout=public&state=claimed&artist=demo'
        );
        await waitForSettledProfileLayout(
          page,
          expectedPublicProfileLayout(width)
        );

        const row = page.getByTestId(
          width === 390
            ? 'profile-identity-social-row'
            : 'profile-desktop-action-row'
        );
        const links = row.locator(':scope > a');
        await expect(links.first()).toBeVisible();
        for (const link of await links.all()) {
          await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
          await expect(link).toHaveCSS('background-image', 'none');
          await expect(link).toHaveCSS('border-width', '0px');
          await expect(link).toHaveCSS('box-shadow', 'none');
          const target = await link.boundingBox();
          expect(target?.width).toBeGreaterThanOrEqual(44);
          expect(target?.height).toBeGreaterThanOrEqual(44);
        }
        if (width === 390) {
          const icons = await links
            .locator('svg')
            .evaluateAll(nodes =>
              nodes.map(node => node.getBoundingClientRect().toJSON())
            );
          expect(icons.at(-1)?.right).toBe(370);
          for (const [index, icon] of icons.entries()) {
            expect(icon).toMatchObject({ width: 20, height: 20 });
            if (index > 0) expect(icon.left - icons[index - 1].left).toBe(44);
          }
        }
      });
    }

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
      { width: 2560, height: 1440 },
    ]) {
      for (const askEnabled of [true, false]) {
        test(`${viewport.width}px with Ask ${askEnabled ? 'on' : 'off'}`, async ({
          page,
        }) => {
          await page.setViewportSize(viewport);
          await installPublicRouteMocks(page);
          await page.goto(
            `/renders/profile-admission?layout=public&state=unclaimed&ask=${askEnabled ? 'on' : 'off'}`
          );
          await waitForSettledProfileLayout(
            page,
            expectedPublicProfileLayout(viewport.width)
          );

          const menu = page.getByRole('button', { name: 'Menu', exact: true });
          const ask = page.getByRole('button', {
            name: 'Ask Jovie about Unfazed',
          });
          const askDialog = page.getByRole('dialog', {
            name: 'Ask Jovie about Unfazed',
          });
          const phone = page.getByRole('button', { name: 'Open On Phone' });
          const qr = page.getByRole('img', {
            name: 'Scan To Open This Profile On Your Phone',
          });
          await expect(phone).toHaveCount(0);
          await expectCenterHit(menu);
          if (askEnabled) {
            await expectCenterHit(ask);
            await ask.click();
            await expect(askDialog).toBeVisible();
            await expect(
              askDialog.getByPlaceholder('Ask about Unfazed…')
            ).toBeFocused();
            await askDialog
              .getByRole('button', { name: 'Close Ask Jovie' })
              .press('Enter');
            await expect(askDialog).toHaveCount(0);
            await expect(ask).toBeFocused();
            await expect(ask.and(page.locator(':focus-visible'))).toHaveCount(
              1
            );
            await expectCenterHit(ask);
          } else {
            await expect(ask).toHaveCount(0);
          }

          await menu.press('Enter');
          if (viewport.width === 390) {
            await expect(
              page
                .getByRole('group', { name: 'Profile Actions' })
                .getByRole('button')
                .first()
            ).toHaveText('Share Profile');
            await expect(phone).toHaveCount(0);
          } else {
            await expectCenterHit(phone);
            await phone.click();
            await expect(phone).toHaveAttribute('aria-expanded', 'true');
            await expect(qr).toHaveJSProperty('naturalWidth', 120);
            await expect(qr).toBeInViewport({ ratio: 1 });
            await expect(askDialog).toHaveCount(0);
            await phone.press('Enter');
            await expect(phone).toHaveAttribute('aria-expanded', 'false');
            await expect(qr).toHaveCount(0);
            await expect(phone).toBeFocused();
            await expect(phone.and(page.locator(':focus-visible'))).toHaveCount(
              1
            );
            await expectCenterHit(phone);
            await phone.press('Space');
            await expect(qr).toHaveJSProperty('naturalWidth', 120);
          }
          await page.keyboard.press('Escape');
          await expect(qr).toHaveCount(0);
          await expect(menu).toBeFocused();
          await expectCenterHit(menu);
          if (askEnabled) await expectCenterHit(ask);
        });
      }
    }
  });
}

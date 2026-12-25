import { expect, test } from '@playwright/test';
import { prepareImagesForScreenshot } from '../product-screenshots/helpers';

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`download copy and layout at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(
      '/iframe.html?id=marketing-pages-download--default&viewMode=story'
    );

    const surface = page.locator('[data-page="download"]');
    const hero = surface.getByTestId('marketing-section-hero');
    await expect(
      hero.getByRole('heading', {
        level: 1,
        name: 'Jovie, Installed Where You Work.',
      })
    ).toBeVisible();
    await expect(
      hero.getByText('The same Jovie account you use on the web, in your Dock.')
    ).toBeVisible();
    await expect(surface).not.toContainText(/\bnative\b/i);
    await page.evaluate(() => document.fonts.ready);
    await prepareImagesForScreenshot(page);

    const downloads = surface.getByRole('link', {
      name: 'Download for Mac',
      exact: true,
    });
    await expect(downloads).toHaveCount(2);
    for (const download of await downloads.all()) {
      await expect(download).toHaveAttribute('href', '/api/desktop/download');
    }

    const install = surface.getByTestId('download-install-details');
    await expect(install.locator('svg')).toHaveCount(0);
    await expect(install.locator('dd')).toHaveCount(6);

    for (const testId of [
      'download-desktop-screenshot',
      'download-releases-screenshot',
    ]) {
      const shot = surface.getByTestId(testId).locator('img:visible');
      await expect(shot).toHaveCount(1);
      expect(
        await shot.evaluate(
          image => (image as HTMLImageElement).naturalWidth > 0
        ),
        `${testId} must load at this width`
      ).toBe(true);
    }

    const releasesHeading = surface.getByRole('heading', {
      level: 2,
      name: 'Everything In Jovie, Closer.',
    });
    await releasesHeading.scrollIntoViewIfNeeded();
    await expect(releasesHeading).toBeVisible();
    expect(
      await releasesHeading.evaluate(
        element => element.scrollWidth <= element.clientWidth
      ),
      'Releases heading must fit its column'
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      ),
      'Page must fit the viewport'
    ).toBe(true);

    const screenshot = testInfo.outputPath(`download-${viewport.width}.png`);
    await page.screenshot({ path: screenshot, fullPage: true });
    await testInfo.attach('download-page.png', {
      path: screenshot,
      contentType: 'image/png',
    });
  });
}

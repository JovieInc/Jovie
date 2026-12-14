import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { expectedPublicProfileLayout } from './utils/profile-desktop-surface';
import { certifyProfileModeHistory } from './utils/profile-mode-history';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('canonical artist navigation', () => {
  // Collect both counterexamples even if the first viewport fails.
  test.describe.configure({ mode: 'default' });
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    test(`survives Home refresh at ${viewport.width}px`, async ({
      browser,
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      await page.setViewportSize(viewport);
      const resultPath = process.env.CANONICAL_PROFILE_RESULT;
      let expectedRevision: string | undefined;
      if (resultPath) {
        const result = JSON.parse(readFileSync(resultPath, 'utf8'));
        expect(result.failed).toBe(false);
        expectedRevision = JSON.parse(readFileSync(result.reportPath, 'utf8'))
          .snapshot.releaseSha;
        expect(expectedRevision).toMatch(/^[a-f0-9]{40}$/);
      }
      const revision = async () => {
        const response = await page.request.get('/api/health/build-info');
        expect(response.ok()).toBe(true);
        const { commitSha } = await response.json();
        expect(commitSha).toMatch(/^[a-f0-9]{40}$/);
        if (expectedRevision) expect(commitSha).toBe(expectedRevision);
        return commitSha as string;
      };
      const before = await revision();
      try {
        // A fresh document must expose Home before the client can set it.
        const firstPaint = await browser.newContext({
          baseURL: testInfo.project.use.baseURL,
          javaScriptEnabled: false,
          viewport,
        });
        try {
          const profile = await firstPaint.newPage();
          expect((await profile.goto('/tim'))?.status()).toBe(200);
          expect((await profile.reload())?.status()).toBe(200);
          const nav = profile.getByRole('navigation', {
            name: 'Profile Navigation',
            exact: true,
          });
          const role =
            expectedPublicProfileLayout(viewport.width) === 'desktop'
              ? 'link'
              : 'button';
          const home = nav.getByRole(role, { name: 'Home', exact: true });
          await expect(home).toBeVisible();
          await expect(home).toHaveAttribute('aria-current', 'page');
          await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
          const screenshot = testInfo.outputPath(
            'home-reloaded-without-js.png'
          );
          await profile.screenshot({
            path: screenshot,
            animations: 'disabled',
          });
          await testInfo.attach('home-reloaded-without-js.png', {
            path: screenshot,
            contentType: 'image/png',
          });
        } finally {
          await firstPaint.close();
        }
        // /tim has no upcoming events, so JOV-14241 hides Events there.
        await certifyProfileModeHistory(page, testInfo, 'tim', {
          events: 'hidden',
        });
      } finally {
        const after = await revision();
        const path = testInfo.outputPath('navigation-revision.json');
        await writeFile(
          path,
          JSON.stringify({ before, after, expectedRevision })
        );
        await testInfo.attach('navigation-revision.json', {
          path,
          contentType: 'application/json',
        });
        expect(after).toBe(before);
      }
    });
  }
});

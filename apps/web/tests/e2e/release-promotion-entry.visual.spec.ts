import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

const releaseId = 'b3ed2163-d674-4ac9-ae34-da03e828037f';

for (const [name, viewport] of [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1440, height: 900 }],
] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test('release selection survives the rendered sign-in handoff and refresh', async ({
      page,
    }, testInfo) => {
      const destination = `/app/library?promotion=${releaseId}`;
      const signIn = `/signin?${new URLSearchParams({ redirect_url: destination })}`;
      const email = page.getByRole('textbox', { name: 'Email', exact: true });

      await page.goto(`/start?job=release-promotion&release=${releaseId}`);
      await expect(page).toHaveURL(url => url.pathname + url.search === signIn);
      await expect(email).toBeInViewport();

      await page.reload();
      await expect(page).toHaveURL(url => url.pathname + url.search === signIn);
      await expect(email).toBeInViewport();
      await testInfo.attach('release-promotion-sign-in', {
        body: await page.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
    });
  });
}

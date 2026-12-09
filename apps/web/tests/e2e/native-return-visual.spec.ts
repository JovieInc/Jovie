import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

const code = 'a'.repeat(32);
const state = 'b'.repeat(32);
const attempt = 'c'.repeat(43);
const handback = new URLSearchParams({
  client: 'macos',
  code,
  state,
  native_attempt: attempt,
});

for (const width of [390, 1440]) {
  test(`Swift Mac sign-in offers the correct app handback at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(`/auth/macos/complete?${handback}`, {
      waitUntil: 'domcontentloaded',
    });

    const returnLink = page.getByRole('link', { name: 'Return to Jovie' });
    await expect(
      page.getByRole('heading', { name: 'Return to Jovie' })
    ).toBeInViewport();
    await expect(returnLink).toBeInViewport();
    await expect(returnLink).toHaveAttribute(
      'href',
      /^ie\.jov\.jovie\.mac:\/\/auth\/complete\?/
    );

    const destination = new URL((await returnLink.getAttribute('href'))!);
    expect(destination.searchParams.get('code')).toBe(code);
    expect(destination.searchParams.get('state')).toBe(state);
    expect(destination.searchParams.get('native_attempt')).toBe(attempt);

    await testInfo.attach('swift-mac-browser-handback', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  });
}

test('the shared browser fallback rejects a Mac return sent to the wrong page', async ({
  page,
}, testInfo) => {
  await page.goto(`/auth/native-return?${handback}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(
    page.getByText(/this sign-in link is missing required information/i)
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Return to Jovie' })).toHaveCount(
    0
  );
  await expect(page.getByTestId('native-protocol-launcher')).toHaveCount(0);

  await testInfo.attach('swift-mac-wrong-page-recovery', {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  });
});

import { APP_ROUTES } from '@/constants/routes';
import { expect, test } from './setup';

/**
 * Visual contract for the public engineering index (JOV-18212): when no story
 * is published yet, `/engineering` must temporarily redirect readers to the
 * changelog instead of painting an empty index. Keeps UI story coverage
 * evidence adjacent to `app/(marketing)/engineering/page.tsx`.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('/engineering redirects to changelog until a story is published', async ({
  page,
}) => {
  const response = await page.goto(APP_ROUTES.ENGINEERING, {
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  expect(response?.status(), '/engineering must serve a document').toBeLessThan(
    400
  );
  await expect
    .poll(() => new URL(page.url()).pathname, { timeout: 20_000 })
    .toBe(APP_ROUTES.CHANGELOG);
  await expect(page.locator('main').first()).toBeVisible();
});

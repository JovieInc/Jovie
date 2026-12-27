import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { setTestAuthBypassSession } from '../helpers/auth';

const NOW = Date.now();
const FIXTURE_CHATS = Array.from({ length: 24 }, (_, index) => {
  const updatedAt = new Date(NOW - (index + 1) * 36 * 3_600_000).toISOString();
  return {
    id: `e2e-history-${index}`,
    title: index === 5 ? 'Spring Release Plan' : `History Fixture ${index}`,
    createdAt: updatedAt,
    updatedAt,
    latestMessageRole: 'user',
    latestTurnStatus: 'completed',
  };
});

test.use({ storageState: { cookies: [], origins: [] } });
// Merge gate: fail rather than skip when the test-auth bypass is off.
test.beforeAll(() => {
  expect(
    process.env.E2E_USE_TEST_AUTH_BYPASS,
    'chat-history-switcher needs E2E_USE_TEST_AUTH_BYPASS=1'
  ).toBe('1');
});

test.use({ viewport: { width: 1440, height: 920 } });
test('the Chat sidebar filters without moving the rail and opens a saved chat', async ({
  page,
}) => {
  await page.route('**/api/chat/conversations?*', route =>
    route.fulfill({ json: { conversations: FIXTURE_CHATS } })
  );
  await setTestAuthBypassSession(page, 'creator-ready');
  await page.goto(APP_ROUTES.CHAT, { waitUntil: 'domcontentloaded' });
  const filter = page.getByRole('searchbox', { name: 'Filter chats' });
  await expect(filter).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('chat-history-trigger')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'New chat', exact: true })
  ).toBeVisible();
  const rail = page.locator('[data-sidebar-contextual-rail]');
  const before = await rail.boundingBox();
  const links = page.getByTestId('chat-contextual-index').getByRole('link');
  await expect(links).toHaveCount(FIXTURE_CHATS.length);
  await filter.fill('release spring');
  await expect(links).toHaveCount(1);
  await expect(links).toHaveText('Spring Release Plan');
  expect(await rail.boundingBox()).toEqual(before);
  await filter.press('Escape');
  await expect(links).toHaveCount(FIXTURE_CHATS.length);
  await filter.press('ArrowDown');
  await expect(links.first()).toBeFocused();
  await filter.fill('release spring');
  await filter.press('Enter');
  await expect(page).toHaveURL(/chat\/e2e-history-5/);
});

test('an artist with no chats starts from the composer', async ({ page }) => {
  await page.route('**/api/chat/conversations?*', route =>
    route.fulfill({ json: { conversations: [] } })
  );
  await setTestAuthBypassSession(page, 'creator-ready');
  await page.goto(APP_ROUTES.CHAT, { waitUntil: 'domcontentloaded' });
  await expect(
    page.getByPlaceholder('Ask Jovie anything', { exact: true })
  ).toBeVisible({ timeout: 60000 });
  await expect(page.locator('[data-sidebar-contextual-list]')).toHaveText('');
  await expect(
    page.getByTestId('chat-empty-state-greeting-text')
  ).toBeVisible();
  await expect(
    page.getByTestId('chat-follow-ups').getByRole('button')
  ).toHaveCount(3);
});

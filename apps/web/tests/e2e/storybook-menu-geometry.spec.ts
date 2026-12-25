import { expect, test } from '@playwright/test';
import { MENUS, verifyMenu } from './menu-family';

test('all menu family stories have a rendered check', async ({ request }) => {
  const response = await request.get('/index.json');
  expect(response.ok()).toBe(true);
  const { entries } = await response.json();
  const prefix = 'verification-menufamily--';
  const stories = Object.keys(entries).filter(
    id => id.startsWith(prefix) && entries[id].type === 'story'
  );
  expect(stories.sort()).toEqual(
    MENUS.map(({ story }) => prefix + story).sort()
  );
});

for (const { story, opener } of MENUS) {
  test(`${story} surface and rows`, async ({ page }) => {
    await verifyMenu(page, story, opener);
  });
}

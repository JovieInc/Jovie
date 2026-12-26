import { expect, test } from '@playwright/test';
import {
  configureShellNavigation,
  waitForShellStory,
} from './utils/shell-navigation';

configureShellNavigation();

const story = (name: string) =>
  `/iframe.html?id=dashboard-navigation-customer-rail--${name}&viewMode=story`;

for (const name of [
  'long-content-thread-titles',
  'loading-threads',
  'empty-threads',
]) {
  test(`the ordinary rail omits the old Chat History group in ${name}`, async ({
    page,
  }) => {
    await page.goto(story(name));
    await waitForShellStory(page);
    await expect(
      page.getByRole('button', { name: 'Chat History' })
    ).toHaveCount(0);
  });
}

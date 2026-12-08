import { test as setup } from '@playwright/test';
import { signInUser } from '../helpers/auth';

const AUTH_FILE = 'tests/.auth/user.json';

setup.describe('Auth Setup', () => {
  setup.describe.configure({ mode: 'serial' });
  setup.setTimeout(360_000);
  setup('authenticate', async ({ page }) => {
    await signInUser(page);
    await page.context().storageState({ path: AUTH_FILE });
  });
});

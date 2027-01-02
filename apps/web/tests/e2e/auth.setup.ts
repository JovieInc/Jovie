import { test as setup } from '@playwright/test';
import { signInUser } from '../helpers/auth';

setup('authenticate', async ({ page }) => {
  setup.setTimeout(360_000);
  // Only persist the real Better Auth session minted by the test persona.
  // Anonymous projects also depend on this setup and have no test persona.
  if (process.env.E2E_USE_TEST_AUTH_BYPASS === '1') await signInUser(page);
  await page.context().storageState({ path: 'tests/.auth/user.json' });
});

import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { PENDING_ARTIST_ID } from '@/lib/app-shell/e2e-dashboard-profile';
import {
  TEST_AUTH_BYPASS_MODE,
  TEST_MODE_COOKIE,
  TEST_PERSONA_COOKIE,
  TEST_USER_ID_COOKIE,
} from '@/lib/auth/test-mode-constants';
import { syntheticBrowser } from '../../../scripts/lib/synthetic-browser.cjs';
import { expectPendingDashboard } from '../tests/e2e/helpers/golden-path-pending-dashboard';

export async function runPendingDashboard() {
  const origin = 'http://127.0.0.1:3157';
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext(
      syntheticBrowser({ baseURL: origin })
    );
    await context.route('**/*', route =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort()
    );
    await context.addCookies(
      Object.entries({
        [TEST_MODE_COOKIE]: TEST_AUTH_BYPASS_MODE,
        [TEST_USER_ID_COOKIE]: PENDING_ARTIST_ID,
        [TEST_PERSONA_COOKIE]: 'creator-ready',
      }).map(([name, value]) => ({ name, value, url: origin }))
    );
    const response = await context.request.get('/api/dev/test-auth/session', {
      timeout: 90_000,
    });
    assert(response.ok());
    const session = await response.json();
    assert.equal(session.active, true);
    assert.equal(session.persona, 'creator-ready');
    assert.equal(session.userId, PENDING_ARTIST_ID);
    await expectPendingDashboard(context, origin);
  } finally {
    await browser.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runPendingDashboard()
    .then(() => {
      console.log(
        'PASS Chromium: signed-in creator-ready artist stayed on /app for five seconds'
      );
    })
    .catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
}

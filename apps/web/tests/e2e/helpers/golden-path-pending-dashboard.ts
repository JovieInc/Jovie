import { strict as assert } from 'node:assert';
import { setTimeout as observeFor } from 'node:timers/promises';
import type { BrowserContext } from '@playwright/test';
import { observeHomeNavigation } from './golden-path-home-navigation';

/** Keep the checkout tab intact and use its signed-in session. */
export async function expectPendingDashboard(
  context: BrowserContext,
  origin: string
) {
  const page = await context.newPage();
  const target = new URL('/app', origin).href;
  const navigation = observeHomeNavigation(page, origin);
  let leftDashboard = false;
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame() && frame.url() !== target)
      leftDashboard = true;
  });
  try {
    await page.goto(target, {
      waitUntil: 'domcontentloaded',
      timeout: 120_000,
    });
    const inbox = page
      .locator('[data-app-shell-frame="true"] #main-content')
      .getByTestId('opportunity-inbox-page');
    await inbox.waitFor({ state: 'visible', timeout: 30_000 });
    // The five seconds are the assertion window, after the real shell replaced its fallback.
    await observeFor(5000);
    const { events, omittedEvents } = navigation.snapshot();
    assert.equal(omittedEvents, 0, 'Dashboard navigation history overflowed');
    assert(
      !events.some(
        e =>
          e.route === 'start' &&
          (e.transport === 'flight' || e.transport === 'document')
      ),
      'Pending artist was sent from /app to /start during the five-second dashboard check'
    );
    assert(!leftDashboard && page.url() === target, 'Pending artist left /app');
    assert(await inbox.isVisible(), 'Dashboard disappeared');
  } finally {
    navigation.dispose();
    await page.close();
  }
}

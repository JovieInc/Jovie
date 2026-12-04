import {
  APP_RENDER_SURFACE_IDS,
  type AppRenderSurfaceId,
} from '@/lib/screen-cert/app-render-surfaces';
import { expect, test } from './setup';
import { expectNoDocumentOverflow } from './utils/mobile-overflow';

/**
 * Visual evidence for the signed-in app render fixtures (JOV-5459). The PR
 * capture cannot load signed-in routes with data, so these surfaces render
 * the real components over explicit fixture state at
 * /renders/surfaces/[surface]. Each must paint its populated state, carry no
 * dead-end copy (JOV-INV-046) and fit a phone without horizontal overflow.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const DEAD_END_COPY = /unavailable|not available|coming soon/i;

const SURFACES: Readonly<
  Record<AppRenderSurfaceId, { testId: string; text: readonly string[] }>
> = {
  'home-survey': {
    testId: 'home-survey-render-fixture',
    text: ['How would you feel if you could no longer use Jovie?'],
  },
  'library-catalog': {
    testId: 'library-catalog-render-fixture',
    text: ['Take Me Over', 'Night Drive', 'Summer Lights'],
  },
  'library-work': {
    testId: 'library-work-render-fixture',
    text: [
      'Take Me Over',
      'Night Drive',
      'Summer Lights',
      'Take Me Over Tee',
      'Night Drive (Official Video)',
    ],
  },
  'metadata-agent': {
    testId: 'metadata-agent-render-fixture',
    text: ['Take Me Over'],
  },
  'presence-connections': {
    testId: 'presence-connections-render-fixture',
    text: ['Tim White'],
  },
  'referral-link': {
    testId: 'referral-link-render-fixture',
    text: ['Referral link', 'https://jov.ie/signup?ref=fixture-code'],
  },
  'settings-connectors': {
    testId: 'settings-connectors-render-fixture',
    text: ['Connected accounts'],
  },
};

test('every app render surface has visual evidence', () => {
  expect(Object.keys(SURFACES).sort()).toEqual(
    [...APP_RENDER_SURFACE_IDS].sort()
  );
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`Ovie discussion shows the Dock and Inbox at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    const inboxRequests: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/ovie/inbox')
        inboxRequests.push(request.method());
    });
    await page.setViewportSize(viewport);
    const response = await page.goto(
      '/renders/surfaces/founder-funnel?capture=ovie-discussion',
      { waitUntil: 'domcontentloaded', timeout: 120_000 }
    );
    expect(response?.status()).toBe(200);
    const fixture = page.getByTestId('ovie-discussion-render-fixture');
    await expect(fixture).toBeVisible({ timeout: 30_000 });
    for (const surface of ['ovie-composer-dock', 'ovie-inbox']) {
      const link = fixture
        .getByTestId(surface)
        .getByRole('link', { name: 'Discuss', exact: true });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute(
        'href',
        '/app/ov/chat?discuss=summer%3Acapture-decision'
      );
    }
    await expectNoDocumentOverflow(page, testInfo, 'Ovie discussion');
    expect(inboxRequests).toEqual([]);
  });
  for (const [surface, expected] of Object.entries(SURFACES)) {
    test(`${surface} paints its fixture state at ${viewport.width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      const response = await page.goto(`/renders/surfaces/${surface}`, {
        waitUntil: 'domcontentloaded',
        timeout: 120_000,
      });
      expect(response?.status()).toBe(200);
      const fixture = page.getByTestId(expected.testId);
      await expect(fixture).toBeVisible({ timeout: 30_000 });
      for (const text of expected.text) {
        await expect(fixture.getByText(text).first()).toBeVisible();
      }
      if (surface === 'settings-connectors') {
        // This fixture deliberately demonstrates deployment_setup. Verify
        // the available path and the truthful blocked path together.
        await expect(
          fixture.getByTestId('connector-setup-notice')
        ).toContainText('Spotify');
        await expect(
          fixture.getByRole('button', { name: 'Connect YouTube' })
        ).toBeEnabled();
        await expect(
          fixture.getByRole('button', { name: 'Connect Spotify' })
        ).toHaveCount(0);
        expect(await fixture.innerText()).not.toMatch(/coming soon/i);
      } else {
        expect(await fixture.innerText()).not.toMatch(DEAD_END_COPY);
      }
      await expectNoDocumentOverflow(
        page,
        testInfo,
        `${surface} at ${viewport.width}px`
      );
      await testInfo.attach(`${surface}-${viewport.width}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
    });
  }
}

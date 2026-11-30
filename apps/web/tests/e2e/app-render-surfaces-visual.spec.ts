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
    text: ['Very Disappointed', 'Send answer'],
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
  test(`album-art paints both candidate previews at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    const {
      ALBUM_ART_CAPTURE_ROUTE,
      installAlbumArtCapture,
      prepareAlbumArtCapture,
    } = await import(
      '../../../../.github/scripts/pr-visual-capture-album-art.mjs'
    );
    await page.setViewportSize(viewport);
    await installAlbumArtCapture(page, ALBUM_ART_CAPTURE_ROUTE);
    const response = await page.goto(ALBUM_ART_CAPTURE_ROUTE);
    expect(response?.status()).toBe(200);
    await prepareAlbumArtCapture(page, 30_000);
    await expectNoDocumentOverflow(
      page,
      testInfo,
      `album-art at ${viewport.width}px`
    );
    await testInfo.attach(`album-art-${viewport.width}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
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
      expect(await fixture.innerText()).not.toMatch(DEAD_END_COPY);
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

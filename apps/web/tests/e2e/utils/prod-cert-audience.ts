import { randomUUID } from 'node:crypto';
import { devices, expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { RETURNING_CANARY_SEED } from '@/lib/synthetic/returning-canary-seed-spec';
import { syntheticBrowser } from '../../../../../scripts/lib/synthetic-browser.cjs';
import {
  assertExactNavigationUrl,
  primeOriginBoundVercelBypass,
} from '../../helpers/vercel-preview';

export function requireReturningArtist(
  profile: { id?: unknown; username?: unknown } | undefined,
  email: string
) {
  if (
    profile?.username !== RETURNING_CANARY_SEED.handle ||
    typeof profile.id !== 'string' ||
    !profile.id ||
    email.trim().toLowerCase() !== RETURNING_CANARY_SEED.email
  ) {
    throw new Error(
      'Refusing to count a visit outside the returning production fixture'
    );
  }
  return { id: profile.id, username: profile.username };
}

const visitPath = '/api/audience/visit';

async function visitAsGuest(
  owner: Page,
  origin: string,
  profileId: string,
  campaign: string,
  accept: boolean
) {
  const browser = owner.context().browser();
  if (!browser) throw new Error('Audience verification requires a browser');
  const profile = new URL('/' + RETURNING_CANARY_SEED.handle, origin);
  profile.searchParams.set('utm_campaign', campaign);
  const guest = await browser.newContext(
    syntheticBrowser({
      ...devices['Desktop Chrome'],
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: { 'x-vercel-ip-country': 'DE' },
    })
  );
  try {
    await primeOriginBoundVercelBypass(guest, origin);
    const page = await guest.newPage();
    // Exercise the stricter opt-in UI even when the runner is in an opt-out
    // region. Never supply a choice, tracking cookie or artist session.
    await page.addInitScript(() => {
      document.cookie = 'jv_cc_required=1; Path=/; SameSite=Lax';
    });
    // Fail closed before sending an unmarked probe, even to our own fixture.
    let blockedVisit = '';
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        request.isNavigationRequest() &&
        (url.origin !== origin || url.pathname !== profile.pathname)
      )
        return route.abort();
      if (url.origin !== origin) return route.continue();
      if (url.pathname === visitPath && request.method() === 'POST') {
        const body = request.postDataJSON();
        if (!request.headers()['x-synthetic-monitoring']) {
          blockedVisit = 'Missing synthetic marker';
          return route.abort();
        }
        if (body?.profileId !== profileId) {
          blockedVisit = 'Blocked a visit for an unexpected profile';
          return route.abort();
        }
        if (body?.utmParams?.campaign !== campaign) {
          blockedVisit = 'Blocked a visit missing the entry campaign';
          return route.abort();
        }
        return route.continue();
      }
      return route.continue();
    });
    let visits = 0;
    page.on('request', request => {
      if (request.method() === 'POST' && request.url() === origin + visitPath)
        visits++;
    });
    await page.goto(profile.href, { waitUntil: 'domcontentloaded' });
    assertExactNavigationUrl(page.url(), origin);
    const banner = page.getByTestId('cookie-banner');
    await expect(banner).toBeVisible({ timeout: 15000 });
    expect(visits, 'A visit fired before the guest chose consent').toBe(0);
    const choice = accept ? 'Accept all' : 'Reject all';
    const [response] = await Promise.all([
      page
        .waitForResponse(
          r =>
            r.url() === origin + visitPath && r.request().method() === 'POST',
          { timeout: accept ? 15000 : 5000 }
        )
        .catch(error => {
          if (error.name !== 'TimeoutError') throw error;
          if (blockedVisit) throw new Error(blockedVisit);
          if (accept)
            throw new Error(
              'Accept all did not produce a profile visit within 15 seconds'
            );
          return null;
        }),
      banner.getByRole('button', { name: choice, exact: true }).click(),
    ]);
    await expect(banner).toBeHidden();
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem('jv_cc') ?? 'null')?.marketing
      ),
      choice + ' did not persist'
    ).toBe(accept);
    expect(visits, choice + ' produced an unexpected visit count').toBe(
      accept ? 1 : 0
    );
    if (response) {
      expect(response.status(), 'Profile visit failed').toBe(200);
      const result = await response.json();
      expect(result).toMatchObject({ success: true, filtered: true });
    }
  } finally {
    await guest.close();
  }
}

export async function verifyAudienceConsent(
  owner: Page,
  origin: string,
  profileId: string
) {
  return test.step(
    'Accept sends a marked visit, Reject sends none and neither adds a visitor',
    async () => {
      const campaign = 'cert-' + randomUUID();
      const audience = await owner.context().newPage();
      let size = 20 + test.info().retry * 16;
      const checkAudience = async () => {
        const url = new URL(APP_ROUTES.CONTACTS_AUDIENCE_LIST, origin);
        url.searchParams.set('pageSize', String(++size));
        url.searchParams.set('sort', 'lastSeen');
        url.searchParams.set('direction', 'desc');
        await audience.goto(url.href, {
          waitUntil: 'domcontentloaded',
          timeout: 12000,
        });
        assertExactNavigationUrl(audience.url(), origin);
        // The loading shell is a different test id. Wait until it is gone so
        // the click runs on the painted Audience page.
        await expect(
          audience.getByTestId('dashboard-audience-loading')
        ).toHaveCount(0, { timeout: 15000 });
        // Count only the painted table. A hidden shell copy keeps the same
        // test id, and Playwright strict mode treats that as two matches.
        const table = audience
          .getByTestId('dashboard-audience-table')
          .filter({ visible: true });
        await expect(table).toHaveCount(1, { timeout: 15000 });
        await expect(table).toBeVisible({ timeout: 5000 });
        // Header actions register after the table mounts. Wait for that
        // control so the row click runs on the mounted table.
        await expect(
          audience.getByRole('button', { name: 'Open contact details' })
        ).toBeVisible({ timeout: 15000 });
        const row = table.locator('tbody tr[data-index]').first();
        await expect(row).toBeVisible({ timeout: 15000 });
        await row.click({ timeout: 5000 });
        const details = audience.getByTestId('audience-details-card');
        // A panel still opening is "not there yet", as on slow deploys.
        await expect(details).toBeVisible({ timeout: 15000 });
        await expect(details.getByText(campaign, { exact: true })).toHaveCount(
          0
        );
      };
      try {
        await visitAsGuest(owner, origin, profileId, campaign, true);
        await checkAudience();
        await visitAsGuest(owner, origin, profileId, campaign, false);
        await checkAudience();
      } finally {
        await audience.close();
      }
    },
    { timeout: 85000 }
  );
}

import { randomUUID } from 'node:crypto';
import { devices, expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { RETURNING_CANARY_SEED } from '@/lib/synthetic/returning-canary-seed-spec';
import {
  assertExactNavigationUrl,
  primeOriginBoundVercelBypass,
} from '../../helpers/vercel-preview';
import { AUDIENCE_VISITS_LABEL } from './audience-visits-row';
import { syntheticTrafficHeaders } from './vercel-automation-headers';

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
  const guest = await browser.newContext({
    ...devices['Desktop Chrome'],
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { 'x-vercel-ip-country': 'DE' },
  });
  try {
    await primeOriginBoundVercelBypass(guest, origin);
    const page = await guest.newPage();
    // Exercise the stricter opt-in UI even when the runner is in an opt-out
    // region. Never supply a choice, tracking cookie or artist session.
    await page.addInitScript(() => {
      document.cookie = 'jv_cc_required=1; Path=/; SameSite=Lax';
    });
    // The only countable traffic is this guest's visit to the owned fixture.
    // Keep other product telemetry marked synthetic, including acquisition.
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
      return route.continue({
        headers: { ...request.headers(), ...syntheticTrafficHeaders(origin) },
      });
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
      expect(
        result.success === true &&
          !result.filtered &&
          result.fingerprint &&
          result.fingerprint !== 'self-filtered',
        'Profile visit was filtered or not recorded'
      ).toBeTruthy();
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
    'Audience counts Accept all and stays unchanged after Reject all',
    async () => {
      const campaign = 'cert-' + randomUUID();
      const audience = await owner.context().newPage();
      // Keep retries disjoint even against older deployments that cache by
      // size. The 30s poll with 1.5s then 3s gaps plus rejection fits in 16.
      let size = 20 + test.info().retry * 16;
      const readNewest = async () => {
        const url = new URL(APP_ROUTES.CONTACTS_AUDIENCE_LIST, origin);
        url.searchParams.set('pageSize', String(++size));
        url.searchParams.set('sort', 'lastSeen');
        url.searchParams.set('direction', 'desc');
        await audience.goto(url.href, {
          waitUntil: 'domcontentloaded',
          timeout: 12000,
        });
        assertExactNavigationUrl(audience.url(), origin);
        const row = audience
          .getByTestId('dashboard-audience-table')
          .locator('tbody tr[data-index]')
          .first();
        await row.click({ timeout: 5000 });
        const details = audience.getByTestId('audience-details-card');
        // A panel still opening is "not there yet": the 30s poll decides.
        const opened = await details
          .waitFor({ state: 'visible', timeout: 5000 })
          .then(() => true)
          .catch(() => false);
        if (!opened) return null;
        if (!(await details.getByText(campaign, { exact: true }).isVisible()))
          return null;
        const visits = details
          .getByText(AUDIENCE_VISITS_LABEL)
          .locator('xpath=following-sibling::span[1]');
        return Number(await visits.innerText({ timeout: 3000 }));
      };
      try {
        await visitAsGuest(owner, origin, profileId, campaign, true);
        let accepted: number | null = null;
        await expect
          .poll(
            async () => {
              accepted = await readNewest();
              return accepted ?? 0;
            },
            {
              timeout: 30000,
              intervals: [1500, 3000],
              message:
                'Accepted visit did not appear in the signed-in Audience panel within 30 seconds',
            }
          )
          .toBeGreaterThan(0);
        await visitAsGuest(
          owner,
          origin,
          profileId,
          'cert-' + randomUUID(),
          false
        );
        expect(
          await readNewest(),
          'Reject all changed the newest Audience row or its visit count'
        ).toBe(accepted);
        console.info(
          'Audience visit verified on the test artist: new campaign visible, visits=' +
            accepted +
            ', unchanged after Reject all'
        );
      } finally {
        await audience.close();
      }
    },
    { timeout: 85000 }
  );
}

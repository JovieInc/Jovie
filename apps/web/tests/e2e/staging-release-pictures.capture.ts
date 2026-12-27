import { neon } from '@neondatabase/serverless';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { buildSmartLinkPath } from '@/lib/discography/utils';
import { ADMITTED_CANARY_FIXTURE as artist } from '@/lib/synthetic/admitted-canary-fixture';
import { assertStagingReleaseFixtureDatabase } from '@/lib/synthetic/staging-release-fixture';
import { isSyntheticCanaryRecipient } from '@/lib/utils/email';
import { recordPlaywrightSensitiveValues } from '../helpers/vercel-preview';
import {
  prepareProductionAuthEmailForm,
  waitForProductionDashboardContent,
} from './utils/production-auth-interaction';
import {
  isProductionCanaryOtpEmail,
  waitForProductionAuthOtp,
} from './utils/production-auth-otp';
import { syntheticTrafficHeaders } from './utils/vercel-automation-headers';

const origin = 'https://staging.jov.ie';
const desktop = { width: 1470, height: 1250 };
const mobile = { width: 390, height: 844 };

interface Song {
  owner: string;
  id: string;
  slug: string;
  title: string;
  full: boolean;
  upcoming: boolean;
}

async function ownedSongs() {
  assertStagingReleaseFixtureDatabase(process.env);
  if (
    process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    process.env.GITHUB_WORKFLOW !== 'Staging release pictures' ||
    process.env.GITHUB_REF !== 'refs/heads/main' ||
    process.env.BASE_URL !== origin ||
    !process.env.DATABASE_URL ||
    !isSyntheticCanaryRecipient(artist.email) ||
    !isProductionCanaryOtpEmail(artist.email)
  )
    throw new Error('Manual staging test artist only');

  // Require the existing owner and an existing visibility row for the round trip.
  const sql = neon(process.env.DATABASE_URL);
  const songs = await sql`
    SELECT p.id AS owner, r.id, r.slug, r.title,
      (r.status <> 'draft' AND r.release_date <= now() AND btrim(r.artwork_url) <> ''
        AND a.approval_status = 'approved' AND a.profile_visibility = 'visible'
        AND a.item_kind = 'release' AND EXISTS (
          SELECT 1 FROM provider_links l WHERE l.release_id = r.id AND btrim(l.url) <> ''
        )) AS full,
      (r.release_date > now() OR r.status = 'draft') AS upcoming
    FROM creator_profiles p JOIN users u ON u.id = p.user_id
    JOIN discog_releases r ON r.creator_profile_id = p.id
    LEFT JOIN library_asset_approval_statuses a ON a.creator_profile_id = p.id AND a.asset_id = r.id::text
    WHERE p.username_normalized = ${artist.handle} AND lower(u.email) = ${artist.email}
      AND p.is_public AND r.deleted_at IS NULL
    ORDER BY r.release_date DESC NULLS LAST`;
  return songs as Song[];
}

async function signIn(page: Page, owner: string) {
  await page.goto(APP_ROUTES.SIGNIN);
  const { submitButton } = await prepareProductionAuthEmailForm(
    page,
    artist.email
  );
  const startedAtMs = Date.now();
  await submitButton.click();
  const code = await waitForProductionAuthOtp({
    email: artist.email,
    startedAtMs,
  });
  recordPlaywrightSensitiveValues([code]);
  await page
    .locator('form[data-auth-email-code-step="code"]')
    .locator(
      '[data-testid="otp-autofill-input"], input[name="code"], input[autocomplete="one-time-code"], input[inputmode="numeric"]'
    )
    .first()
    .fill(code);
  await page.waitForURL(
    url => url.origin === origin && url.pathname.startsWith('/app')
  );
  await waitForProductionDashboardContent(page);
  const response = await page.request.get('/api/dashboard/profile', {
    maxRedirects: 0,
  });
  const { profile } = await response.json();
  if (profile?.id !== owner || profile.username !== artist.handle)
    throw new Error('Unexpected signed-in artist');
}

async function picture(page: Page, name: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images)
        .filter(img => img.loading !== 'lazy')
        .map(img => img.decode().catch(() => false))
    );
  });
  const url = new URL(page.url());
  if (url.origin !== origin || /[?&](key|token)=/i.test(url.search))
    throw new Error('Unexpected picture location');
  // Protect visible text, form values and truncated share fields, including
  // content mounted in portals after the menu opens.
  const sensitive = /\S+@\S+|https?:\/\/|jov\.ie\/|[?&](key|token)=/i;
  // Playwright concatenates adjacent labels. Check rendered line breaks
  // before treating a whole group of short fields as a single long token.
  await page.getByText(/\b[\w-]{28,}\b/).evaluateAll(matches => {
    for (const element of matches) {
      if (
        !(element instanceof HTMLElement) ||
        /\b[\w-]{28,}\b/.test(element.innerText)
      )
        element.setAttribute('data-mask-token', '');
    }
  });
  const mask = [
    page.locator('input, textarea, iframe, [contenteditable=true]'),
    page.locator(
      '[data-testid^="library-share-url-cell-"], [data-testid="work-inspector-share"]'
    ),
    page.getByText(sensitive),
    page.locator('[data-mask-token]'),
  ];
  await page.screenshot({
    path: `test-results/release-pictures/${name}-${page.viewportSize()?.width}.png`,
    animations: 'disabled',
    mask,
    maskColor: '#777',
    timeout: 8000,
  });
}

async function releasePanel(page: Page, songs: Song[]) {
  await page.setViewportSize(desktop);
  // Use the same navigation and accessible list as the signed-in journeys.
  // The cached, bounded catalog need not contain the newest database row.
  await page.goto(APP_ROUTES.RELEASES, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(
    url =>
      url.origin === origin &&
      url.pathname === APP_ROUTES.LIBRARY &&
      url.searchParams.get('view') === 'releases'
  );
  const list = page.getByRole('list', { name: 'Releases', exact: true });
  const rows = list.getByRole('listitem');
  await rows.first().waitFor({ state: 'visible' });
  const displayed = await rows.evaluateAll(items =>
    items.map(item => ({
      id: item.getAttribute('data-release-id'),
      title: item.getAttribute('aria-label'),
    }))
  );
  const song = songs.find(
    item =>
      item.full &&
      displayed.some(row => row.id === item.id && row.title === item.title)
  );
  if (!song)
    throw new Error('No approved test release matched the signed-in list');
  const row = list.locator(`[data-release-id="${song.id}"]`);
  await row.hover();
  await row.getByRole('button', { name: /^Release actions for / }).click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  await picture(page, 'row-menu');
  await page.keyboard.press('Escape');
  await row.click();
  const panel = page.getByTestId('release-sidebar');
  await panel.waitFor({ state: 'visible' });
  await expect(panel.getByTestId('release-live-card')).toBeVisible();
  const details = panel
    .getByTestId('release-properties-card')
    .getByRole('button', { name: /Details/i })
    .first();
  if ((await details.getAttribute('aria-expanded')) !== 'true')
    await details.click();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  await panel
    .locator('[data-testid="release-smart-link-analytics"][aria-busy="true"]')
    .waitFor({ state: 'hidden' });
  await panel.getByText('Loading results…').waitFor({ state: 'hidden' });
  await picture(page, 'release-details');
  await panel.getByTestId('drawer-card-overflow-trigger').click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  await picture(page, 'panel-menu');
  return song;
}

async function upcomingPanel(page: Page, song: Song) {
  for (const size of [desktop, mobile]) {
    await page.setViewportSize(size);
    await page.goto(`${APP_ROUTES.LIBRARY}?work=${song.id}`);
    const access = page
      .getByTestId('work-inspector-share')
      .getByLabel('Link Access', { exact: true });
    await expect(
      page.getByTestId(`library-asset-share-${song.id}`)
    ).toBeVisible();
    await access.scrollIntoViewIfNeeded();
    await expect(access).toBeInViewport();
    await picture(page, 'unreleased-access');
  }
}

async function visitor(
  browser: Browser,
  song: Song,
  state: 'private' | 'public'
) {
  const url = origin + buildSmartLinkPath(artist.handle, song.slug);
  const page = await browser.newPage({
    viewport: mobile,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: syntheticTrafficHeaders(origin),
  });
  try {
    const response = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: 12000,
    });
    if (page.url() !== url) throw new Error('Release address changed');
    if (state === 'public') {
      expect(response?.ok()).toBe(true);
      await page
        .getByText(song.title, { exact: true })
        .first()
        .waitFor({ timeout: 8000 });
    } else {
      await page
        .getByTestId('not-found')
        .or(page.getByTestId('unpublished-entity-alerts'))
        .first()
        .waitFor({ timeout: 8000 });
      expect(await page.getByText(song.title, { exact: true }).count()).toBe(0);
      console.log(
        (await page.getByTestId('not-found').isVisible())
          ? 'Private visitor saw not found'
          : 'Private visitor saw an alerts signup'
      );
    }
    await picture(page, `visitor-${state}`);
  } finally {
    await page.close();
  }
}

async function visibility(
  page: Page,
  song: Song,
  profileVisibility: 'hidden' | 'visible'
) {
  const response = await page.request.patch('/api/library/profile-visibility', {
    data: {
      profileId: song.owner,
      assetId: song.id,
      itemKind: 'release',
      profileVisibility,
    },
    headers: { Origin: origin },
    maxRedirects: 0,
    timeout: 10000,
  });
  const saved = await response.json();
  if (
    !response.ok() ||
    !saved.ok ||
    saved.assetId !== song.id ||
    saved.profileVisibility !== profileVisibility
  )
    throw new Error('Visibility not confirmed');
}

// Playwright gives cleanup an independent timeout even if navigation or
// image decoding times out. Arm it before the request can reach the server.
let restore: Song | undefined;
test.afterEach(async ({ page, browser }) => {
  if (!restore) return;
  const song = restore;
  try {
    await visibility(page, song, 'visible');
    if (!(await ownedSongs()).some(item => item.id === song.id && item.full))
      throw new Error('Visibility readback failed');
    await visitor(browser, song, 'public');
    restore = undefined;
    console.log('Restored and verified public on the same address');
  } catch {
    throw new Error(
      'RESTORE FAILED: staging test release could not be verified public again'
    );
  }
});

test('manual test artist release review', async ({ page, browser }) => {
  const songs = await ownedSongs();
  const owner = songs.find(item => item.full)?.owner;
  if (!owner) throw new Error('No approved test song');
  await signIn(page, owner);
  const song = await releasePanel(
    page,
    songs.filter(item => item.owner === owner)
  );
  if (!/^[a-z0-9_.-]+$/i.test(song.slug) || /^\.{1,2}$/.test(song.slug))
    throw new Error(
      'No complete approved public song on the existing staging test artist'
    );
  const upcoming = songs.find(item => item.upcoming);
  if (upcoming) await upcomingPanel(page, upcoming);
  else
    console.warn(
      '::warning::No unreleased test song. No substitute or new song was created.'
    );
  await visitor(browser, song, 'public');
  if (!(await ownedSongs()).some(item => item.id === song.id && item.full))
    throw new Error('Test release changed during capture');
  restore = song;
  await visibility(page, song, 'hidden');
  await visitor(browser, song, 'private');
});

#!/usr/bin/env node
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { syntheticBrowser } from '../lib/synthetic-browser.cjs';
import { waitForProductionAuthOtp } from '../lib/synthetic-otp.mjs';
import { installPassageRoute } from '../synthetic-passage-mint.mjs';
import { guardCustomer } from './first-customer.mjs';
import { reachSignInCode } from './flow-new-user.mjs';
import { runSignupAdmission } from './run-signup-admission.mjs';

const origin = 'https://jov.ie';
const title = 'Midnight Horizon';
const web = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const iso = date => date.toISOString().slice(0, 10);
const format = date =>
  date.toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });

// Only static checkpoints reach the public summary. Never forward errors,
// page text, the lease service response or Playwright diagnostics.
function step(label) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + label + '\n');
}

function loadWeb(path) {
  return tsImport(`../../apps/web/${path}`, {
    parentURL: import.meta.url,
    tsconfig: fileURLToPath(
      new URL('../../apps/web/tsconfig.json', import.meta.url)
    ),
  });
}

async function signup(page, { EMAIL: email, ARTIST, ARTIST_SPOTIFY }, handle) {
  await installPassageRoute(page, {
    origin,
    rootSecret: process.env.CRON_SECRET,
    sub: email,
    run: handle,
    extraHeaders: { 'x-synthetic-monitoring': 'prod-cert' },
  });
  await guardCustomer(page, origin);
  const { code, codeInput } = await reachSignInCode({
    page,
    email,
    ARTIST,
    ARTIST_SPOTIFY,
    origin,
    handle,
    timeout: 60000,
    snap: async () => {},
    otp: async startedAtMs => {
      const value = await waitForProductionAuthOtp({
        email,
        startedAtMs,
        timeoutMs: 45000,
      });
      web('./scripts/lighthouse-vercel-bypass.cjs').recordSensitiveValues(
        process.env.PLAYWRIGHT_DYNAMIC_SECRETS_FILE,
        [email, value]
      );
      return value;
    },
  });
  const [response] = await Promise.all([
    page.waitForResponse(
      async res => {
        if (
          res.url() !== origin + '/api/onboarding/claim' ||
          res.request().method() !== 'POST'
        )
          return false;
        const body = await res.json().catch(() => null);
        return (
          !res.ok() ||
          Boolean(
            body?.profile?.profileId || body?.waitlist || body?.profileError
          )
        );
      },
      { timeout: 60000 }
    ),
    codeInput.fill(code),
  ]);
  assert(response.ok());
  const claim = await response.json();
  assert(!claim.waitlist && !claim.proofPending && !claim.profileError);
  assert.equal(claim.profile.handle, handle);
  const profileId = claim.profile.profileId;
  assert(profileId);
  await page.waitForURL(
    url =>
      url.origin === origin && !['/start', '/signin'].includes(url.pathname)
  );
  const session = await page.request.get(origin + '/api/dashboard/profile', {
    maxRedirects: 0,
  });
  assert.equal((await session.json()).profile?.id, profileId);
  return profileId;
}

async function chooseDate(page, id, date) {
  const trigger = page.locator('#' + id);
  await trigger.click();
  const grid = page.getByRole('grid');
  await grid.waitFor();
  if (iso(date).slice(0, 7) !== iso(new Date()).slice(0, 7))
    await page.getByRole('button', { name: /next month/i }).click();
  await grid.getByRole('button', { name: new RegExp(format(date)) }).click();
  if (await grid.isVisible()) await trigger.click();
  await grid.waitFor({ state: 'hidden' });
}

// Original artwork, generated locally. No remote image or personal files.
async function cover(page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    const sky = ctx.createLinearGradient(0, 0, 0, 1200);
    sky.addColorStop(0, '#120e42');
    sky.addColorStop(0.68, '#fd795d');
    sky.addColorStop(1, '#1c164e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1200, 1200);
    ctx.fillStyle = '#ffe9a2';
    ctx.beginPath();
    ctx.arc(600, 640, 230, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c164e';
    for (let i = 0; i < 21; i++) ctx.fillRect(0, 750 + i * 22, 1200, 4 + i);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return {
    name: 'horizon.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  };
}

async function createRelease(page, date, today) {
  await page.goto(origin + '/app/releases', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('new-release-header-trigger').click();
  await page.getByTestId('new-release-add-manually').click();
  const form = page.getByTestId('add-release-sidebar');
  await form.locator('#release-title').fill(title);
  await chooseDate(page, 'release-date', date);
  await chooseDate(page, 'reveal-date', today);
  await form.locator('input[type=file]').setInputFiles(await cover(page));
  await form.locator('img[src^="blob:"]').waitFor();
  const [upload] = await Promise.all([
    page.waitForResponse(
      res =>
        res
          .url()
          .startsWith(origin + '/api/images/artwork/upload?releaseId=') &&
        res.request().method() === 'POST'
    ),
    form.getByRole('button', { name: 'Create Release', exact: true }).click(),
  ]);
  assert(upload.ok());
  const id = new URL(upload.url()).searchParams.get('releaseId');
  assert.match(id, /^[a-f0-9-]{36}$/);
  return id;
}

async function addLink(page, id, url) {
  await page.goto(origin + '/app/releases', { waitUntil: 'domcontentloaded' });
  const row = page
    .getByRole('list', { name: 'Releases', exact: true })
    .locator(`[data-release-id="${id}"]`);
  assert.equal(await row.getAttribute('aria-label'), title);
  await row.click();
  const panel = page.getByTestId('release-sidebar');
  await panel.getByTestId('release-sidebar-add-dsp-link').click();
  await panel.getByRole('combobox', { name: 'Provider' }).click();
  await page.getByRole('option', { name: 'Spotify', exact: true }).click();
  await panel.locator('input[type=url]').fill(url);
  await panel.getByRole('button', { name: 'Add', exact: true }).click();
  await panel
    .locator('[data-dsp-status=linked][data-provider=spotify]')
    .waitFor();
}

async function publish(page, id) {
  await page.goto(origin + '/app/library?work=' + id, {
    waitUntil: 'domcontentloaded',
  });
  const approval = page.getByTestId('library-approval-status-select-' + id);
  await approval.waitFor();
  if (!(await approval.getByText('Approved', { exact: true }).isVisible())) {
    await approval.click();
    const [saved] = await Promise.all([
      page.waitForResponse(
        res =>
          res.url() === origin + '/api/library/approval-status' &&
          res.request().method() !== 'GET'
      ),
      page.getByRole('menu').getByText('Approved', { exact: true }).click(),
    ]);
    assert(saved.ok());
  }
  const access = page
    .getByTestId('work-inspector-share')
    .getByRole('radio', { name: 'Public', exact: true });
  if ((await access.getAttribute('aria-checked')) !== 'true')
    await access.click();
  await page
    .getByTestId('work-inspector-share')
    .getByRole('radio', { name: 'Public', checked: true })
    .waitFor();
}

export function checkCount(text, date, now) {
  const digits = /^(\d+)D(\d+)H(\d+)M$/.exec(text);
  assert(digits);
  const [, days, hours, minutes] = digits.map(Number);
  assert(days > 0 && hours < 24 && minutes < 60);
  const remaining = Math.floor((date.getTime() - now) / 60000);
  const shown = days * 1440 + hours * 60 + minutes;
  // The hero updates on a one-minute interval.
  assert(remaining > 0 && shown >= remaining && shown <= remaining + 1);
}

export async function checkHero(page, date, artist) {
  await page
    .getByRole('heading', { level: 1, name: title, exact: true })
    .waitFor();
  await page
    .getByText(title + ' by ' + artist + ' is not out yet.', { exact: true })
    .waitFor({ state: 'attached' });
  const timer = page.getByTestId('release-countdown');
  const day = timer.locator('time');
  await day.waitFor();
  assert.equal(await day.getAttribute('datetime'), iso(date));
  assert.equal(await day.innerText(), format(date));
  const count = timer.locator('time + div');
  await count.waitFor();
  checkCount(await count.textContent(), date, Date.now());
  const join = page.getByRole('button', { name: 'Get alerts', exact: true });
  await join.waitFor();
  assert(await join.isEnabled());
  return join;
}

const context = Object.freeze({
  serviceWorkers: 'block',
  timezoneId: 'UTC',
  locale: 'en-US',
});

async function visit(browser, width, url, date, artist) {
  const page = await browser.newPage(
    syntheticBrowser({
      ...context,
      viewport: { width, height: width === 390 ? 844 : 900 },
      extraHTTPHeaders: { 'x-synthetic-monitoring': 'prod-cert' },
    })
  );
  try {
    assert.deepEqual(await page.context().cookies(), []);
    await guardCustomer(page, origin);
    await page.route('**/*', route =>
      ['GET', 'HEAD'].includes(route.request().method())
        ? route.fallback()
        : route.abort()
    );
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200);
    assert.equal(page.url(), url);
    const join = await checkHero(page, date, artist);
    const reject = page.getByRole('button', { name: /reject all/i });
    if (await reject.isVisible()) await reject.click();
    const coverImage = page
      .locator('img[alt="Midnight Horizon artwork"]:visible')
      .first();
    await coverImage.waitFor();
    assert(
      await coverImage.evaluate(async image => {
        await image.decode();
        return image.naturalWidth > 1 && image.naturalHeight > 1;
      })
    );
    await page.evaluate(() => document.fonts.ready.then(() => true));
    assert.equal(page.url(), url);
    await page.screenshot({
      path: `apps/web/test-results/countdown/countdown-${width}.png`,
      animations: 'disabled',
      fullPage: true,
      mask: [
        page.locator('input,textarea,iframe'),
        page.getByText(/@|\b[\w-]{28,}\b|[?&](key|token)=/i),
      ],
    });
    await join.click();
    await page
      .getByRole('dialog', { name: 'Join the list', exact: true })
      .waitFor();
  } finally {
    await page.close();
  }
}

async function journey(sql, env, runId) {
  const email = env.EMAIL;
  assert.match(
    email,
    /^browse-ready\+synthetic-prodcert-l[a-f0-9]{20}@jov\.ie$/u
  );
  const [fresh] =
    await sql`SELECT 1 FROM test_account_leases WHERE email=${email}
    AND owner='signup-admission' AND run_id=${runId} AND purpose='walk'
    AND expires_at>now() AND released_at IS NULL AND closed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM users WHERE email=${email})`;
  assert(fresh);
  const browser = await web('playwright').chromium.launch();
  try {
    const page = await browser.newPage(
      syntheticBrowser({
        ...context,
        viewport: { width: 1440, height: 900 },
      })
    );
    const handle = 'gpcount' + randomBytes(8).toString('hex');
    step('Signing up with the fresh test lease');
    const profile = await signup(page, env, handle);
    step('Checking ownership and the active trial');
    const { expect } = web('@playwright/test');
    await expect
      .poll(
        async () => {
          const [owner] =
            await sql`SELECT 1 FROM creator_profiles p JOIN users u ON p.user_id=u.id
        JOIN test_account_leases l ON l.email=u.email WHERE p.id=${profile}
        AND p.username_normalized=${handle} AND u.email=${email} AND u.plan='trial'
        AND u.trial_ends_at>now() AND p.is_public AND l.run_id=${runId}
        AND l.released_at IS NULL AND l.closed_at IS NULL AND l.expires_at>now()`;
          return Boolean(owner);
        },
        { timeout: 60000 }
      )
      .toBe(true);
    const today = new Date();
    const date = new Date(iso(today));
    date.setUTCDate(date.getUTCDate() + 10);
    step('Creating a future single with a cover and a reveal date');
    const id = await createRelease(page, date, today);
    const [release] = await sql`SELECT slug FROM discog_releases WHERE id=${id}
      AND creator_profile_id=${profile} AND title=${title} AND status='scheduled'
      AND artwork_url IS NOT NULL AND release_date::date=${iso(date)}::date
      AND reveal_date::date=${iso(today)}::date`;
    assert.match(release.slug, /^[a-z0-9-]+$/);
    step('Adding a streaming link from the test catalog');
    const [link] =
      await sql`SELECT pl.url FROM provider_links pl JOIN discog_releases r ON r.id=pl.release_id
      WHERE r.creator_profile_id=${profile} AND r.id<>${id} AND r.deleted_at IS NULL
      AND pl.owner_type='release' AND pl.provider_id='spotify'
      AND pl.url LIKE 'https://open.spotify.com/album/%' LIMIT 1`;
    assert.match(
      link.url,
      /^https:\/\/open\.spotify\.com\/album\/[a-zA-Z0-9]{22}$/
    );
    await addLink(page, id, link.url);
    step('Approving the single and checking Public in Work');
    await publish(page, id);
    await expect
      .poll(
        async () => {
          const [ready] =
            await sql`SELECT 1 FROM library_asset_approval_statuses a
        JOIN provider_links pl ON pl.release_id::text=a.asset_id
        WHERE a.asset_id=${id} AND a.creator_profile_id=${profile} AND a.approval_status='approved'
        AND a.profile_visibility='visible' AND pl.owner_type='release' AND pl.url=${link.url}`;
          return Boolean(ready);
        },
        { timeout: 15000 }
      )
      .toBe(true);
    await page.close();
    const url = origin + '/' + handle + '/' + release.slug;
    step('Opening the public countdown signed out on mobile');
    await visit(browser, 390, url, date, env.ARTIST);
    step('Mobile title date count and list drawer passed');
    await visit(browser, 1440, url, date, env.ARTIST);
    step('Desktop title date count and list drawer passed');
  } finally {
    await browser.close();
  }
}

async function main() {
  assert.equal(process.env.GITHUB_WORKFLOW, 'Staging release pictures');
  assert.equal(process.env.GITHUB_REPOSITORY, 'JovieInc/Jovie');
  assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  assert.match(process.env.GITHUB_RUN_ID, /^\d+$/);
  const runId = 'signup-' + process.env.GITHUB_RUN_ID + '-390';
  const { callTestAccountLease } = await loadWeb(
    'lib/accounts/test-account-lease-client.ts'
  );
  const { SHARED_E2E_ARTIST_POOL, selectUnclaimedCertArtist } = await loadWeb(
    'lib/synthetic/prodcert-artist-fixture.ts'
  );
  const neonModule = '@neondatabase/serverless';
  const sql = web(neonModule).neon(process.env.DATABASE_URL);
  let released = false;
  const passed = await runSignupAdmission({
    runId,
    selectArtist: () =>
      selectUnclaimedCertArtist(
        SHARED_E2E_ARTIST_POOL,
        async id =>
          (
            await sql`SELECT 1 FROM creator_profiles WHERE spotify_id=${id} LIMIT 1`
          ).length > 0
      ),
    lease: async (action, body) => {
      const result = await callTestAccountLease({
        action,
        origin,
        secret: process.env.CRON_SECRET,
        body,
      });
      if (action === 'release') released = true;
      return result;
    },
    walk: async env => {
      await journey(sql, env, runId);
      return { steps: [], exitCode: 0 };
    },
    reportSteps: (_, exitCode) => ({
      result: exitCode === 0 ? 'complete' : 'failed',
      passed: exitCode === 0,
      lines: [],
    }),
    print: () => {},
  });
  if (!released) step('Test lease release was not confirmed');
  assert(passed && released);
  step('Countdown passed and test lease released');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(() => {
    process.exitCode = 1;
  });
}

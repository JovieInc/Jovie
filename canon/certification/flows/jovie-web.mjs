// Public-app certification golden path (JovieInc/ci certify/walk).
// One snap per configured stage id; DOM must match oraclePattern in jovie-web.json.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = process.env.WEB_ROOT ?? resolve(HERE, '../../../apps/web');
const require = createRequire(join(WEB, 'package.json'));
const { neon } = require('@neondatabase/serverless');

const ARTIST = process.env.ARTIST ?? 'Unmarked Cars';
const ARTIST_SPOTIFY =
  process.env.ARTIST_SPOTIFY ??
  'https://open.spotify.com/artist/6TWG4bY1qzp0lJuxxFtl6F';

async function otp(sql, email, startedAt) {
  const id = `sign-in-otp-${email}`;
  for (let i = 0; i < 45; i += 1) {
    const rows =
      await sql`SELECT value, created_at FROM ba_verifications WHERE identifier = ${id} AND created_at >= ${new Date(startedAt - 30000)} AND expires_at > now() ORDER BY created_at DESC LIMIT 1`;
    if (rows[0]) return rows[0].value.slice(0, rows[0].value.lastIndexOf(':'));
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error('otp timeout');
}

export default async function flow({ page, snap, settle, account, baseUrl }) {
  const email = account?.email;
  assert.ok(email, 'canary email required');
  const origin = new URL(baseUrl).origin;
  const timeout = 60_000;
  const handle =
    process.env.REPLY1 ?? process.env.HANDLE ?? `gp${Date.now().toString(36)}`;
  assert.match(handle, /^[a-z0-9][a-z0-9_-]{0,29}$/u);
  const sql = neon(process.env.DATABASE_URL);

  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await snap('homepage', 'homepage');
  const reject = page.getByRole('button', { name: /reject all/i });
  if (await reject.isVisible()) await reject.click();

  await page
    .getByRole('link', { name: 'Claim your profile', exact: true })
    .and(page.getByTestId('homepage-primary-cta'))
    .click({ timeout });
  await page.waitForURL(
    url => url.origin === origin && url.pathname === '/start',
    { timeout }
  );

  const input = page.getByLabel('Chat Message Input', { exact: true });
  const send = page.getByRole('button', { name: 'Send message', exact: true });
  // A blank /start opens the Who are you? step (JOV-17962).
  await page
    .getByRole('combobox', { name: 'Who are you?', exact: true })
    .fill(ARTIST_SPOTIFY, { timeout });
  await page.getByTestId('onboarding-who-use-link').click({ timeout });
  // Step 2 names the artist and shows their own covers.
  const musicStep = page.locator(
    '[data-testid="onboarding-music-step"][data-music-state="ready"]:not([data-catalog-releases="0"])'
  );
  await musicStep.waitFor({ timeout });
  await page
    .getByText(ARTIST, { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor({ timeout });
  await page
    .getByRole('button', { name: 'That’s Me', exact: true })
    .click({ timeout });

  const handleCard = page.getByTestId('onboarding-handle-check').last();
  if (!(await handleCard.isVisible())) {
    await input.fill('Set my profile handle', { timeout });
    await send.click({ timeout });
  }
  await handleCard.getByTestId('onboarding-edit-handle').click({ timeout });
  await handleCard.getByLabel('Edit Proposed Handle').fill(handle, { timeout });
  await handleCard.getByTestId('onboarding-confirm-handle').click({ timeout });
  await snap('artist', 'handle confirmed');

  const field = page.getByRole('textbox', { name: /^email/i }).last();
  await field.fill(email, { timeout });
  const signedUpAt = Date.now();
  await page
    .getByRole('button', { name: /send sign-in code/i })
    .last()
    .click({ timeout });
  const code = await otp(sql, email, signedUpAt);
  const codeInput = page.getByTestId('otp-autofill-input').first();
  await codeInput.waitFor({ timeout });
  await snap('claim', 'signup otp step');
  const claim = await Promise.all([
    page.waitForResponse(
      response => {
        const url = new URL(response.url());
        return (
          url.origin === origin &&
          url.pathname === '/api/onboarding/claim' &&
          response.request().method() === 'POST'
        );
      },
      { timeout }
    ),
    codeInput.fill(code, { timeout }),
  ]).then(([response]) => response);
  assert.ok(claim.ok(), `Onboarding claim returned HTTP ${claim.status()}`);

  const profilePath = `/${handle}`;
  const response = await page.goto(`${origin}${profilePath}?mode=listen`, {
    waitUntil: 'domcontentloaded',
    timeout,
  });
  assert.equal(
    response?.status(),
    200,
    'Public profile did not return HTTP 200'
  );
  await page
    .getByRole('heading', { level: 1, name: ARTIST, exact: true })
    .waitFor({ timeout });
  await page
    .locator(`a[href^="${profilePath}/"]:visible`)
    .first()
    .waitFor({ timeout });
  await snap('profile-live', 'profile live');

  await page.goto(`${origin}/pricing`, {
    waitUntil: 'domcontentloaded',
    timeout,
  });
  await settle(3000);
  await snap('checkout', 'pricing');
}

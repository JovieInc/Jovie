import { pathToFileURL } from 'node:url';
import { chromium, type Page } from 'playwright';
import { SHARED_E2E_ARTIST_POOL } from '@/lib/synthetic/prodcert-artist-fixture';
import { syntheticBrowser } from '../../../scripts/lib/synthetic-browser.cjs';

const origin = 'https://staging.jov.ie';

class AdmissionRejected extends Error {}

export async function verifyAdmission(probe = runProbe) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await probe();
      return;
    } catch (error) {
      if (error instanceof AdmissionRejected) throw error;
      if (attempt === 2) {
        console.warn(
          '::warning::Anonymous staging admission could not be verified after two attempts. No server decision received.'
        );
      }
    }
  }
}

// A fresh browser per attempt also clears an interrupted onboarding draft.
// Bound the entire journey, including a stalled response stream.
async function runProbe() {
  const browser = await chromium.launch({ timeout: 15000 });
  const deadline = setTimeout(() => void browser.close(), 55000);
  try {
    await checkAdmission(await browser.newPage(syntheticBrowser()));
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

export async function checkAdmission(page: Page) {
  page.setDefaultTimeout(30_000);
  const start = await page.goto(`${origin}/start`, {
    waitUntil: 'load',
  });
  if (!start?.ok() || new URL(page.url()).origin !== origin) {
    throw new Error(
      `Staging start failed: ${start?.status()} (${start?.headers()['x-vercel-mitigated'] ?? 'no challenge'})`
    );
  }
  const who = page.locator('[data-onboarding-who-input]');
  const confirm = page.getByTestId('onboarding-music-confirm');
  const conflict = page.getByTestId('onboarding-music-conflict');
  // Other staging journeys may have claimed a fixture. Only an identity
  // conflict may move to another artist, never a failed admission.
  for (const artist of SHARED_E2E_ARTIST_POOL) {
    await who.fill(artist.url);
    await page.getByTestId('onboarding-who-use-link').click();
    await confirm.or(conflict).waitFor();
    if (await confirm.isVisible()) break;
    await page.getByTestId('onboarding-music-reject').click();
  }
  if (!(await confirm.isVisible()))
    throw new Error('No available staging fixture artist');
  await confirm.click();
  const handle = 'probe' + crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  await page.getByLabel('Your Address', { exact: true }).fill(handle);
  await page.getByText('It’s yours if you want it').waitFor();
  const [response] = await Promise.all([
    page.waitForResponse(
      r => r.url() === origin + '/api/chat' && r.request().method() === 'POST'
    ),
    page.getByTestId('onboarding-confirm-handle').click(),
  ]);
  const stream = await response.text();
  for (const line of stream.split('\n')) {
    if (!line.startsWith('data: {')) continue;
    let output;
    try {
      output = JSON.parse(line.slice(6)).output;
    } catch {
      continue;
    }
    if (output?.action !== 'propose_next_step' || output.claimHandle !== handle)
      continue;
    if (
      output.decision?.kind === 'waitlist' &&
      output.decision.rationale === 'signup_undecided' &&
      !output.decision.goldenPathHold
    )
      continue;
    if (response.ok() && output.decision?.kind === 'instant_access') {
      console.log('Anonymous staging sign-up: instant_access');
      return;
    }
    throw new AdmissionRejected(
      `Expected instant_access, got ${output.decision?.kind} (${output.decision?.goldenPathHold ?? 'unknown hold'})`
    );
  }
  throw new Error(
    `No anonymous staging admission decision (HTTP ${response.status()})`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  verifyAdmission().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright';

const origin = 'https://staging.jov.ie';

const holds = [
  'hold_auto_accept_disabled',
  'hold_capacity_full',
  'hold_golden_path_not_green',
  'hold_learnings_unavailable',
  'hold_open_learnings',
  'hold_support_load',
];

class AdmissionRejected extends Error {
  constructor(
    status: number,
    decision?: { kind?: unknown; goldenPathHold?: unknown; rationale?: unknown }
  ) {
    const kind = ['waitlist', 'instant_access', 'needs_more_info'].find(
      code => code === decision?.kind
    );
    const reason =
      holds.find(code => code === decision?.goldenPathHold) ??
      (decision?.rationale === 'signup_undecided'
        ? 'signup_undecided'
        : 'unknown');
    const http = Number.isInteger(status) && status >= 100 && status <= 599;
    super(
      `admission_rejected HTTP ${http ? status : 0} got ${kind ?? 'unexpected'} reason=${reason}`
    );
  }
}

export async function verifyAdmission(probe: () => Promise<void>) {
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

async function loadProbe() {
  const { chromium } = await import('playwright');
  const { SHARED_E2E_ARTIST_POOL } = await import(
    '@/lib/synthetic/prodcert-artist-fixture'
  );
  // A fresh browser per attempt also clears an interrupted onboarding draft.
  // Bound the entire journey, including a stalled response stream.
  return async () => {
    const browser = await chromium.launch({ timeout: 15000 });
    const deadline = setTimeout(() => void browser.close(), 55000);
    try {
      await checkAdmission(await browser.newPage(), SHARED_E2E_ARTIST_POOL);
    } finally {
      clearTimeout(deadline);
      await browser.close();
    }
  };
}

export async function checkAdmission(
  page: Page,
  artists: readonly { url: string }[]
) {
  page.setDefaultTimeout(30_000);
  const start = await page.goto(`${origin}/start`, {
    waitUntil: 'load',
  });
  if (!start?.ok() || new URL(page.url()).origin !== origin) {
    throw new Error('staging_start_failed');
  }
  const who = page.locator('[data-onboarding-who-input]');
  const confirm = page.getByTestId('onboarding-music-confirm');
  const conflict = page.getByTestId('onboarding-music-conflict');
  // Other staging journeys may have claimed a fixture. Only an identity
  // conflict may move to another artist, never a failed admission.
  for (const artist of artists) {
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
    if (response.ok() && output.decision?.kind === 'instant_access') {
      console.log('Anonymous staging sign-up: instant_access');
      return;
    }
    throw new AdmissionRejected(response.status(), output.decision);
  }
  throw new Error(
    `No anonymous staging admission decision (HTTP ${response.status()})`
  );
}

export async function runAdmissionCli(load = loadProbe) {
  try {
    const probe = await load();
    console.log('::notice::admission_probe_started');
    await verifyAdmission(probe);
    return 0;
  } catch (error) {
    console.error(
      error instanceof AdmissionRejected
        ? `::error::${error.message}`
        : '::error::admission_startup_failed'
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runAdmissionCli().then(code => {
    if (code) process.exitCode = code;
  });
}

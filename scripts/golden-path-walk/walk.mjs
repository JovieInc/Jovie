#!/usr/bin/env node
// Golden-path walk recorder (golden-path cert, 2026-10-31).
//
// Walks production as a canary visitor and writes the dogfood-judge run
// contract (scripts/dogfood-judge/ingest.mjs): steps.json, walk.webm, NN.png
// screenshots, dom/NN.txt, console.json, canary.json. The same run feeds the
// buyer-eval gate.
//
//   CRON_SECRET=… DATABASE_URL=… BETTER_AUTH_SECRET=… node scripts/golden-path-walk/walk.mjs
//     FLOW=./flow-new-user.mjs (default) | ./flow-returning.mjs
//       | ./flow-chat-media.mjs (with BROWSER_CHANNEL=chrome)
//     OUT=<dir> MOBILE=1 HANDLE=<chosen handle>
//     EMAIL=<canary> (flow-returning: browse-ready+clerk_test@jov.ie)
//
// Safety: only prodcert canary addresses (lib/synthetic/prodcert-identities.ts);
// the shared OTP reader and passage mint enforce canary identity; the
// teardown releases shared-pool artist bindings held by canary accounts
// (same contract as releaseGoldenPathTestBindings). Run it from a host other
// than your workstation if you walk often: anonymous chat is 20 msgs/IP/hour.
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRIVATE_LAUNCH_FIXTURE } from '../../apps/web/lib/synthetic/private-launch-fixture.ts';
import {
  customerFailure,
  customerPicture,
  customerWidth,
  guardCustomer,
} from './first-customer.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const flowPath = resolve(HERE, process.env.FLOW ?? './flow-new-user.mjs');
if (
  flowPath === join(HERE, 'flow-launch.mjs') ||
  process.env.LAUNCH_CUSTODY !== undefined ||
  [process.env.HANDLE, process.env.REPLY1].some(
    value => value?.trim().toLowerCase() === PRIVATE_LAUNCH_FIXTURE.handle
  )
) {
  process.stderr.write(
    'Launch walk disabled: invite delivery and independent withdrawal are not available.\n'
  );
  process.exit(1);
}
const customer = Boolean(customerWidth(process.env));
if (
  customer &&
  (!process.env.CUSTOMER_RUN ||
    process.env.ORIGIN !== 'https://jov.ie' ||
    flowPath !== join(HERE, 'flow-signup-admission.mjs'))
)
  throw new Error('Invalid live walk');
const run = `gp${Date.now().toString(36)}`;
const email =
  process.env.EMAIL ?? `browse-ready+synthetic-prodcert-${run}@jov.ie`;
const CANARY =
  /^browse-ready\+(?:clerk_test|synthetic-prodcert-[a-z\d]{6,24})@jov\.ie$/u;
if (!CANARY.test(email)) {
  process.stderr.write('Walk refused: not a supported canary identity.\n');
  process.exit(1);
}
const flow = await import(flowPath).then(
  mod => mod.default,
  () => null
);
if (typeof flow !== 'function') {
  process.stderr.write('Walk refused: flow could not be loaded.\n');
  process.exit(1);
}
const { waitForProductionAuthOtp } = await import('../lib/synthetic-otp.mjs');
const { installPassageRoute } = await import('../synthetic-passage-mint.mjs');
const { syntheticBrowser } = await import('../lib/synthetic-browser.cjs');
const WEB = process.env.WEB_ROOT ?? resolve(HERE, '../../apps/web');
const require = createRequire(process.env.PW_BASE ?? join(WEB, 'package.json'));
const { chromium } = require('playwright');
// Resolved from apps/web at runtime (createRequire above); a variable keeps the
// scripts typecheck from resolving it against the repo root.
const NEON_MODULE = '@neondatabase/serverless';
const { neon } = require(NEON_MODULE);

const ORIGIN = process.env.ORIGIN ?? 'https://jov.ie';
const OUT = process.env.OUT ?? join(process.cwd(), `run-${Date.now()}`);
// Unmarked Pavement left the shared pool for the admitted canary (#24002).
const ARTIST = process.env.ARTIST ?? 'Unmarked Cars';
const ARTIST_SPOTIFY =
  process.env.ARTIST_SPOTIFY ??
  'https://open.spotify.com/artist/6TWG4bY1qzp0lJuxxFtl6F';
const STOP_AFTER = process.env.STOP_AFTER ?? '';
const VIEWPORT = process.env.MOBILE
  ? { width: 390, height: 844 }
  : { width: 1440, height: 900 };
// Shared e2e artist pool, read from its single source of truth.
const POOL = [
  ...readFileSync(
    join(WEB, 'lib/synthetic/prodcert-artist-fixture.ts'),
    'utf8'
  ).matchAll(/spotifyId: '([A-Za-z0-9]{22})'/gu),
].map(m => m[1]);
mkdirSync(join(OUT, 'dom'), { recursive: true });
mkdirSync(join(OUT, 'video'), { recursive: true });

const sql = neon(process.env.DATABASE_URL);
async function otp(startedAtMs) {
  const code = await waitForProductionAuthOtp({
    email,
    startedAtMs,
    timeoutMs: 45_000,
  });
  if (customer)
    require('./scripts/lighthouse-vercel-bypass.cjs').recordSensitiveValues(
      process.env.PLAYWRIGHT_DYNAMIC_SECRETS_FILE,
      [code, email]
    );
  return code;
}

// Chromium's fake camera and microphone, so a flow that records (the studio
// smoke) gets a live stream; flows that never ask for media are unaffected.
// BROWSER_CHANNEL=chrome uses installed Google Chrome, which (unlike the
// bundled Chromium) decodes H.264, for flows that play uploaded video.
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || undefined,
  headless: !process.env.HEADED,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
});
const context = await browser.newContext(
  syntheticBrowser({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    serviceWorkers: customer ? 'block' : undefined,
    recordVideo: customer
      ? undefined
      : { dir: join(OUT, 'video'), size: VIEWPORT },
    userAgent: undefined,
  })
);
const t0 = Date.now();
const page = await context.newPage();
await installPassageRoute(page, {
  origin: ORIGIN,
  rootSecret: process.env.CRON_SECRET,
  sub: email,
  run,
  extraHeaders: { 'x-synthetic-monitoring': 'prod-cert' },
});
if (customer) await guardCustomer(page, ORIGIN);
await context
  .addCookies([
    {
      name: 'jv_cc',
      value: encodeURIComponent(
        JSON.stringify({ essential: true, analytics: false, marketing: false })
      ),
      domain: new URL(ORIGIN).hostname,
      path: '/',
    },
  ])
  .catch(() => {});

const consoleNotes = {};
let current = 'boot';
page.on('console', m => {
  if (m.type() === 'error')
    (consoleNotes[current] ??= []).push(`console: ${m.text().slice(0, 300)}`);
});
page.on('pageerror', e =>
  (consoleNotes[current] ??= []).push(`pageerror: ${String(e).slice(0, 300)}`)
);
// The claim response decides where a new visitor lands; keep it as evidence.
page.on('response', async r => {
  if (new URL(r.url()).pathname !== '/api/onboarding/claim') return;
  const body = await r.text().catch(() => '');
  (consoleNotes[current] ??= []).push(
    `claim ${r.status()} ${body.slice(0, 400)}`
  );
});
// Uploads go straight to file storage, so its failures count as the app's.
const watched = u =>
  u.origin === ORIGIN ||
  /(^|\.)(vercel\.com|vercel-storage\.com|r2\.cloudflarestorage\.com)$/u.test(
    u.host
  );
page.on('response', r => {
  const u = new URL(r.url());
  if (r.status() >= 400 && watched(u))
    (consoleNotes[current] ??= []).push(
      `http ${r.status()} ${u.host}${u.pathname}`
    );
});
page.on('requestfailed', r => {
  const u = new URL(r.url());
  if (watched(u))
    (consoleNotes[current] ??= []).push(
      `failed ${u.host}${u.pathname} ${r.failure()?.errorText ?? ''}`
    );
});

const steps = [];
let n = 0;
async function snap(title, extra = {}, capturePage = page) {
  n += 1;
  const id = String(n).padStart(2, '0');
  if (customer) {
    await customerPicture(capturePage, title, id, VIEWPORT.width);
    steps.push({ step: id, title, ...extra });
    return;
  }
  const shot = `${id}.png`;
  await page.screenshot({ path: join(OUT, shot) }).catch(() => {});
  const text = await page
    .locator('body')
    .innerText()
    .catch(() => '');
  writeFileSync(join(OUT, 'dom', `${id}.txt`), text);
  steps.push({
    step: id,
    title,
    url: page.url(),
    screenshot: shot,
    video: 'walk.webm',
    videoOffsetSec: (Date.now() - t0) / 1000,
    ...extra,
  });
  process.stderr.write(
    `[${id}] ${((Date.now() - t0) / 1000).toFixed(1)}s ${title} ${page.url()}\n`
  );
  current = id;
  if (STOP_AFTER && title.startsWith(STOP_AFTER)) throw new Error('STOP');
}
const settle = (ms = 1500) => page.waitForTimeout(ms);

let failure = null;
try {
  await flow({
    page,
    customer,
    snap,
    settle,
    otp,
    email,
    ARTIST,
    ARTIST_SPOTIFY,
    ORIGIN,
    run,
    sql,
  });
} catch (e) {
  if (String(e.message) !== 'STOP') {
    failure = String(e.stack ?? e).slice(0, 2000);
    if (!customer) process.stderr.write(`walk failure: ${failure}\n`);
    if (customer) steps.push(customerFailure(e));
    else await snap('failure state').catch(() => {});
    // Agents can't always download artifacts, so the browser's errors and
    // failed requests go to the job log too.
    if (!customer)
      process.stderr.write(
        `walk notes: ${JSON.stringify(consoleNotes).slice(0, 4000)}\n`
      );
  }
}
await settle(1000);
await context.close();
// Teardown: free shared-pool artists claimed by canary accounts.
if (POOL.length) {
  // One HTTP transaction so the system RLS session applies to the update.
  await sql.transaction([
    sql`SELECT set_config('app.clerk_user_id', 'system_golden_path_walk', true)`,
    sql`UPDATE creator_profiles SET spotify_id = NULL, spotify_url = NULL, updated_at = now()
      WHERE spotify_id = ANY(${POOL}) AND user_id IN (
        SELECT id FROM users WHERE email = ${email}
          AND email LIKE 'browse-ready+synthetic-prodcert-%@jov.ie')`,
  ]);
}
await browser.close();
const vids = readdirSync(join(OUT, 'video'));
if (vids[0]) renameSync(join(OUT, 'video', vids[0]), join(OUT, 'walk.webm'));
writeFileSync(join(OUT, 'steps.json'), JSON.stringify(steps, null, 2));
if (customer) process.exit(failure ? 1 : 0);
writeFileSync(
  join(OUT, 'console.json'),
  JSON.stringify(
    Object.fromEntries(
      Object.entries(consoleNotes).map(([k, v]) => [k, v.join('\n')])
    ),
    null,
    2
  )
);
writeFileSync(
  join(OUT, 'canary.json'),
  JSON.stringify(
    { identities: [email, run, 'browse-ready+synthetic-prodcert'] },
    null,
    2
  )
);
writeFileSync(
  join(OUT, 'meta.json'),
  JSON.stringify(
    {
      origin: ORIGIN,
      email,
      run,
      artist: ARTIST,
      viewport: VIEWPORT,
      failure,
      startedAt: new Date(t0).toISOString(),
    },
    null,
    2
  )
);
process.stderr.write(
  `done ${OUT} failure=${failure ? failure.split('\n')[0] : 'none'}\n`
);
if (failure) process.exitCode = 1;

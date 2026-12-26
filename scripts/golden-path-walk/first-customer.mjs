import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';

const web = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const { recordSensitiveValues } = web('./scripts/lighthouse-vercel-bypass.cjs');
const stripe = 'https://checkout.stripe.com';
const live = 'https://jov.ie';
const stops = [
  'homepage',
  'who are you step',
  'artist catalog preview',
  'handle confirmed',
  'signup otp step',
  'admission decided',
  'signed in',
  'app filled',
  'audience',
  'pricing',
  'pricing destination',
  'monthly offer',
  'stripe checkout',
  'profile live',
  'page still private',
];

// The repository is public, so a stop is named from these fixed lists only.
// Never publish the error itself: it can hold an address or a checkout link.
const stages = [
  'before sign-in finished',
  'signed in',
  'public page',
  'public page name',
  'public page photo',
  'public page picture',
  'release list',
  'audience numbers',
  'audience details',
  'live price list',
  'pricing page load',
  'pricing card',
  'pricing card price',
  'pricing picture',
  'pricing button',
  'upgrade page',
  'upgrade page price',
  'upgrade page picture',
  'checkout answer',
  'checkout answer not ok',
  'stripe page load',
  'stripe plan name',
  'stripe price',
  'stripe picture',
];
/** @type {[string, RegExp][]} */
const kinds = [
  ['timeout', /Timeout|timed out/i],
  ['interrupted navigation', /interrupted by another|ERR_ABORTED/i],
  ['page replaced', /context was destroyed|not attached|detached/i],
  ['page closed', /has been closed|Target closed/i],
  ['more than one match', /strict mode violation/i],
  ['network error', /net::ERR_/i],
  ['check failed', /AssertionError|ERR_ASSERTION/],
];
let stage = stages[0];
function at(name) {
  assert.ok(stages.includes(name));
  stage = name;
}

/** The step recorded when a customer walk stops early: fixed words only. */
export function customerFailure(error) {
  const text = `${error?.name} ${error?.code} ${error?.message}`;
  return {
    title: 'stopped',
    stage,
    kind: kinds.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other error',
  };
}

/**
 * A streamed page briefly holds a waiting copy and the real one, then moves the
 * real one into place. Look only at what a person sees, and act again when the
 * page swapped underneath. Any other failure, or a third swap, still stops.
 */
export function onScreen(page, testId) {
  return page.getByTestId(testId).filter({ visible: true }).first();
}
export async function steady(action) {
  for (let left = 2; ; left -= 1) {
    try {
      return await action();
    } catch (error) {
      if (left === 0 || customerFailure(error).kind !== 'page replaced')
        throw error;
    }
  }
}

export function customerWidth(env) {
  if (!env.CUSTOMER_WIDTH) return 0;
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(env.GITHUB_WORKFLOW, 'Staging release pictures');
  assert.equal(env.GITHUB_REPOSITORY, 'JovieInc/Jovie');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.ok(['390', '1440'].includes(env.CUSTOMER_WIDTH));
  return Number(env.CUSTOMER_WIDTH);
}

export function customerReport(steps, exitCode) {
  const list = Array.isArray(steps) ? steps : [];
  const titles = list
    .map(step => step?.title)
    .filter(title => stops.includes(title));
  const lines = [
    'Email delivery: not proven (database code, awaiting JOV-17790).',
    ...titles.map(title => 'step: ' + title),
  ];
  const stopped = list.find(step => step?.title === 'stopped');
  if (stopped) {
    const kind = kinds.find(([name]) => name === stopped.kind)?.[0];
    lines.push(
      `Stopped at: ${stages.includes(stopped.stage) ? stopped.stage : 'unknown'} (${kind ?? 'other error'})`
    );
  }
  const reached = titles.includes('stripe checkout');
  const expected = stops.filter(
    name =>
      ![
        'page still private',
        'pricing destination',
        'admission decided',
      ].includes(name)
  );
  const passed =
    exitCode === 0 &&
    expected.length === titles.length &&
    expected.every(
      (name, i) =>
        titles[i] === name ||
        (name === 'profile live' && titles[i] === 'page still private')
    );
  if (titles.includes('page still private'))
    lines.push('Public page result: page still private');
  else if (!titles.includes('profile live'))
    lines.push('Page live: not proven. No approval attempted.');
  lines.push(
    reached
      ? 'Live checkout opened. No payment submitted.'
      : 'Checkout not proven.'
  );
  return {
    passed,
    result: passed
      ? titles.includes('page still private')
        ? 'page still private'
        : 'complete'
      : 'incomplete',
    lines,
  };
}

export function blocked(url) {
  if (url.hostname.endsWith('.stripe.com'))
    return /\/(?:confirm|complete|submit)(?:\/|$)/u.test(url.pathname);
  return (
    url.origin === live &&
    (/^\/api\/(?:audience\/visit|profile\/view|analytics|track|admin|internal)(?:\/|$)/i.test(
      url.pathname
    ) ||
      /page[-_]?view/i.test(url.pathname))
  );
}

export async function guardCustomer(page, origin) {
  assert.equal(origin, live);
  let budget = 2400;
  let dynamic = 200;
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === live && url.pathname === '/api/stripe/checkout')
      return route.abort();
    if (blocked(url) || --budget < 0) return route.abort();
    if (
      url.origin === live &&
      !url.pathname.startsWith('/_next/static/') &&
      --dynamic < 0
    )
      return route.abort();
    return route.fallback();
  });
}

// No raw DOM, traces, checkout URLs, provider errors or video leave the
// temporary lease directory. Only fixed-name, masked stops can be published.
export async function customerPicture(page, title, id, width) {
  if (!stops.includes(title)) return;
  if (title === 'homepage')
    await page.getByTestId('homepage-primary-cta').waitFor();
  const url = new URL(page.url());
  assert.equal(url.origin, title === 'stripe checkout' ? stripe : live);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const cookies = await page.context().cookies(url.origin);
  const values = [
    ...new Set(
      cookies.map(c => c.value).filter(v => v.length >= 4 && !/\s/.test(v))
    ),
  ];
  if (values.length)
    recordSensitiveValues(process.env.PLAYWRIGHT_DYNAMIC_SECRETS_FILE, values);
  const mask = [
    page.locator(
      'input,textarea,iframe,[contenteditable=true],canvas, [data-testid="otp-autofill-input"]'
    ),
    page.getByText(
      /@|browse-ready|synthetic-prodcert|\b\d{6}\b|cs_(live|test)|\b[\w-]{28,}\b|[?&](key|token)=/i
    ),
    page.locator(
      'tbody tr[data-index] td:not(:last-child),.audience-phone-face,.audience-phone-face + div'
    ),
  ];
  if (title === 'signup otp step') mask.push(page.locator('form'));
  if (url.origin === stripe)
    mask.push(page.locator('form,[autocomplete], [class*="CustomerEmail"]'));
  await page.screenshot({
    path: join(
      'apps/web/test-results/first-customer',
      id + '-' + title.replaceAll(' ', '-') + '-' + width + '.png'
    ),
    animations: 'disabled',
    mask,
    maskColor: '#454a52',
  });
}

function summary(text) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

async function audience(page, sql, id, snap) {
  at('audience numbers');
  const [stored] = await sql`
    SELECT count(*)::int AS total,
      (count(*) FILTER (WHERE type <> 'anonymous'))::int AS identified,
      (count(*) FILTER (WHERE type IN ('email','sms')))::int AS contacts,
      (count(*) FILTER (WHERE first_seen_at < date_trunc('day',now() AT TIME ZONE 'UTC')-interval '89 days'))::int AS baseline
    FROM audience_members WHERE creator_profile_id=${id}`;
  await page.goto(live + '/app/contacts?tab=audience&view=all', {
    waitUntil: 'domcontentloaded',
  });
  const table = onScreen(page, 'dashboard-audience-table');
  await table.waitFor({ timeout: 30000 });
  if (!stored.total) {
    await table.getByRole('button', { name: 'Copy Profile Link' }).waitFor();
    summary('Audience stored 0 · displayed empty page');
  } else {
    const displayed = [];
    for (const label of ['All People', 'Identified', 'Contacts']) {
      const button = page.getByRole('button', {
        name: new RegExp('^' + label + ' [0-9,]+$'),
      });
      const n = await button.locator('span').last().innerText();
      assert.match(n, /^[0-9,]+$/);
      displayed.push(Number(n.replaceAll(',', '')));
    }
    const actual = [stored.total, stored.identified, stored.contacts];
    summary(
      `All People / Identified / Contacts · stored ${actual.join('/')} · displayed ${displayed.join('/')}`
    );
    assert.deepEqual(displayed, actual);
    const number = n => n.toLocaleString('en-US');
    assert.equal(
      await page.locator('#audience-overview-count span').innerText(),
      number(stored.total)
    );
    if (stored.total - stored.baseline >= 2)
      await page
        .getByRole('img', {
          name: `People over the last 90 days, from ${number(stored.baseline)} to ${number(stored.total)}`,
        })
        .waitFor();
  }
  await snap('audience');
  if (stored.total) {
    at('audience details');
    await table
      .locator(
        'tbody tr[data-index]:visible,button[aria-label^="View details for "]:visible'
      )
      .first()
      .click();
    await page.getByTestId('audience-details-card').waitFor();
  }
}

/** Press the button once and follow the browser to Stripe. Never pays. */
export async function openLiveCheckout(page, start, priceId) {
  const endpoint = live + '/api/stripe/checkout';
  let opened = false;
  await page.route(endpoint, route => {
    const req = route.request();
    if (
      opened ||
      req.method() !== 'POST' ||
      req.postDataJSON()?.priceId !== priceId
    )
      return route.abort();
    opened = true;
    return route.continue();
  });
  // The browser leaves for Stripe as soon as it has the answer, which discards
  // the answer's body. Read where the browser went instead of that body.
  at('checkout answer');
  const answered = page.waitForResponse(endpoint);
  const arrived = page.waitForURL(isLiveCheckout, { waitUntil: 'commit' });
  arrived.catch(() => {});
  const [response] = await Promise.all([answered, start.click()]);
  at('checkout answer not ok');
  assert.ok(opened && response.ok());
  at('stripe page load');
  await arrived;
}

async function checkout(page, snap) {
  at('live price list');
  const load = path =>
    tsImport('../../apps/web/' + path, {
      parentURL: import.meta.url,
      tsconfig: web.resolve('./tsconfig.json'),
    });
  const { canonicalProPriceId } = await load('scripts/live-checkout-probe.ts');
  const { ARTIST_VISIBILITY_OFFER } = await load('lib/config/plan-prices.ts');
  const offer = ARTIST_VISIBILITY_OFFER.pro;
  const pricing = await page.request.get(live + '/api/stripe/pricing-options', {
    maxRedirects: 0,
  });
  const priceId = canonicalProPriceId(await pricing.json());
  at('pricing page load');
  await page.goto(live + '/pricing', { waitUntil: 'domcontentloaded' });
  at('pricing card');
  const card = onScreen(page, 'marketing-pricing-plan-pro');
  await steady(() => card.scrollIntoViewIfNeeded());
  at('pricing card price');
  await card
    .getByText('$' + offer.monthlyUsd, { exact: false })
    .first()
    .waitFor();
  at('pricing picture');
  await snap('pricing');
  at('pricing button');
  // Follow the real CTA, including any redirects. A new claim prompt is a
  // broken handoff for an already signed-in artist. Never deep-link past it.
  await card.getByRole('link').first().click();
  at('upgrade page');
  const start = onScreen(page, 'onboarding-checkout-start');
  try {
    await start.waitFor({ timeout: 30000 });
    assert.equal(new URL(page.url()).origin, live);
  } catch (error) {
    await snap('pricing destination');
    throw error;
  }
  await page
    .getByRole('heading', { name: offer.displayName, exact: true })
    .waitFor();
  at('upgrade page price');
  const price = await onScreen(page, 'onboarding-checkout-price').innerText();
  assert.equal(Number(price.replace('$', '')), offer.monthlyUsd);
  at('upgrade page picture');
  await snap('monthly offer');
  await openLiveCheckout(page, start, priceId);
  // The terminal stop only reads Stripe's hosted order. Never enter details,
  // redeem a coupon, submit the form or invoke the API probe's write path.
  at('stripe plan name');
  await page
    .getByText(offer.displayName, { exact: false })
    .filter({ visible: true })
    .first()
    .waitFor();
  at('stripe price');
  await page
    .getByText(new RegExp('[$]' + offer.monthlyUsd + '(?:[.]00)?(?![.0-9])'))
    .filter({ visible: true })
    .first()
    .waitFor();
  at('stripe picture');
  await snap('stripe checkout');
}

// Stripe opens the same hosted page at /c/pay or /g/pay, its choice per session.
export function isLiveCheckout(url) {
  return (
    url.origin === stripe &&
    /^\/[cg]\/pay\/cs_live_[A-Za-z0-9]+$/u.test(url.pathname)
  );
}

export async function checkGuestPage(guest, snap, handle, artist, publicPage) {
  const path = '/' + handle;
  const response = await guest.goto(live + path, {
    waitUntil: 'domcontentloaded',
  });
  const current = new URL(guest.url());
  assert.ok(current.origin === live && current.pathname === path);
  if (!publicPage && response?.status() === 404) {
    await snap('page still private', {}, guest);
    return;
  }
  assert.equal(response?.status(), 200);
  assert.ok(publicPage, 'Private profile was visible to a guest');
  // Phones and computers lay the artist out differently: only the name's test
  // id is shared, and the photo sits beside the name, not inside it.
  at('public page name');
  const name = onScreen(guest, 'profile-header');
  await name.waitFor();
  assert.equal((await name.innerText()).trim(), artist);
  at('public page photo');
  const photo = guest
    .locator(
      ['profile-identity-portrait', 'profile-desktop-cover']
        .map(id => `[data-testid="${id}"] img:visible`)
        .join(', ')
    )
    .first();
  await photo.waitFor();
  await photo.evaluate(async image => {
    await image.decode();
    if (
      !image.currentSrc ||
      image.naturalWidth <= 1 ||
      image.naturalHeight <= 1
    )
      throw new Error('Missing artist photo');
  });
  at('public page picture');
  await snap('profile live', {}, guest);
}

async function guestProfile(viewport, snap, handle, artist, publicPage) {
  const browser = await web('playwright').chromium.launch();
  try {
    const guest = await browser.newPage({
      viewport,
      serviceWorkers: 'block',
      extraHTTPHeaders: { 'x-synthetic-monitoring': 'prod-cert' },
    });
    await guardCustomer(guest, live);
    await guest.route('**/*', route =>
      ['GET', 'HEAD'].includes(route.request().method())
        ? route.fallback()
        : route.abort()
    );
    await checkGuestPage(guest, snap, handle, artist, publicPage);
  } finally {
    await browser.close();
  }
}

export async function finishCustomer({
  page,
  snap,
  sql,
  email,
  handle,
  profileId,
  artist,
  origin,
  publicPage,
}) {
  assert.equal(origin, live);
  at('signed in');
  const [owner] = await sql`SELECT p.is_public FROM creator_profiles p
    JOIN users u ON p.user_id=u.id JOIN test_account_leases l ON l.email=u.email
    WHERE p.id=${profileId} AND p.username_normalized=${handle} AND u.email=${email}
      AND l.run_id=${process.env.CUSTOMER_RUN} AND l.released_at IS NULL AND l.expires_at>now()`;
  assert.equal(owner?.is_public, publicPage);
  const session = await page.request.get(live + '/api/dashboard/profile', {
    maxRedirects: 0,
  });
  assert.equal((await session.json()).profile?.id, profileId);
  await page.waitForURL(
    url => url.origin === live && !['/start', '/signin'].includes(url.pathname)
  );
  await snap('signed in');
  at('release list');
  await page.goto(live + '/app/releases', { waitUntil: 'domcontentloaded' });
  const release = page
    .getByRole('list', { name: 'Releases', exact: true })
    .getByRole('listitem')
    .first();
  await release.waitFor({ timeout: 60000 });
  const [match] =
    await sql`SELECT 1 FROM discog_releases WHERE creator_profile_id=${profileId} AND id=${await release.getAttribute('data-release-id')} AND deleted_at IS NULL`;
  assert.ok(match);
  await snap('app filled');
  await audience(page, sql, profileId, snap);
  await checkout(page, snap);
  // Last, in its own browser: a page fault must not hide whether people can buy.
  at('public page');
  await guestProfile(page.viewportSize(), snap, handle, artist, publicPage);
}

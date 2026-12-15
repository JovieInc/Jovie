// Static guard: no third-party tracker component is mounted on a route where
// people type (signin, signup, onboarding, chat/dashboard, billing, claim,
// waitlist, release alerts). Canon: gbrain
// decisions/company/privacy-tracking-compliance-guidelines-2026-10-31.
// Catches the CIPA wiretap pattern (pixel + typed phone/email) before merge.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';

const ROOT = new URL('../../', import.meta.url).pathname;
const APP = join(ROOT, 'apps/web/app');
export const TRACKER_COMPONENTS = [
  'MetaPixel',
  'GoogleAnalytics',
  'InstantlyPixel',
  'EditorialRetargeting',
];
export const INPUT_ROUTE_DIRS = [
  '(auth)',
  'onboarding',
  'app',
  'account',
  'billing',
  'claim',
  'waitlist',
  'artist-selection',
  'auth',
  'auth-return',
  'desktop-auth',
  'mobile-auth-return',
  '[username]/alerts',
];
// Existing exceptions from canon/privacy/tracker-registry.json. Removing a
// mount is safe; adding one elsewhere requires a policy decision.

const KNOWN_MOUNTS = {
  'apps/web/app/[username]/page.tsx':
    'Meta pixel on public artist profiles (registry: meta).',
  'apps/web/app/(marketing)/blog/[slug]/page.tsx':
    'EditorialRetargeting fires only on approved paid-promotion articles. Open conflict: articles carry an email signup, so an approved article becomes an input page (counsel brief Q4).',
};

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.[jt]sx?$/.test(name) && !/\.(?:test|spec)\./.test(name))
      out.push(p);
  }
  return out;
}

const mountRe = new RegExp(`<(${TRACKER_COMPONENTS.join('|')})\\b`);

const trackerImportRe = new RegExp(
  `['"][^'"\\n]*/(?:${TRACKER_COMPONENTS.join('|')})(?:\\.[jt]sx?)?['"]`
);
const trackingScriptRe =
  /\/ga-consent-init\.js|googletagmanager\.com\/gtag\/js|connect\.facebook\.net\/[^\s'"]*fbevents\.js|r2\.leadsy\.ai\/tag\.js/i;

export function mounts(text) {
  return (
    mountRe.test(text) ||
    trackerImportRe.test(text) ||
    trackingScriptRe.test(text)
  );
}

test('tracker detector sees mounts, aliased imports, and direct script URLs', () => {
  assert.equal(mounts('return <MetaPixel pixelIds={ids} />'), true);
  assert.equal(
    mounts(
      "import { MetaPixel as Pixel } from '@/features/tracking/MetaPixel';"
    ),
    true
  );
  assert.equal(mounts('<script src="/ga-consent-init.js" />'), true);
  assert.equal(
    mounts('<script src="https://connect.facebook.net/en_US/fbevents.js" />'),
    true
  );
  assert.equal(
    mounts(
      '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" />'
    ),
    false
  );
  assert.equal(mounts('// MetaPixel used to live here'), false);
});

test('no tracker component on input routes', () => {
  const offenders = [];
  for (const dir of INPUT_ROUTE_DIRS) {
    let files = [];
    try {
      files = walk(join(APP, dir));
    } catch {
      continue;
    }
    for (const f of files) {
      if (mounts(readFileSync(f, 'utf8'))) offenders.push(relative(ROOT, f));
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `tracker mounted on an input route: ${offenders.join(', ')}`
  );
});

test('trackers are absent from the shared layout and every unapproved route', () => {
  const found = walk(APP)
    .filter(f => mounts(readFileSync(f, 'utf8')))
    .map(f => relative(ROOT, f))
    .sort();
  assert.deepEqual(
    found.filter(file => !Object.hasOwn(KNOWN_MOUNTS, file)),
    []
  );
});

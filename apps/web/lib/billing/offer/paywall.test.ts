import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { getEntitlements } from '@/lib/entitlements/registry';
import { RATE_LIMITERS } from '@/lib/rate-limit/config';
import { paywall, paywallFor, UPGRADE_OFFER_LINES } from './paywall';

const free = getEntitlements('free');
const pro = getEntitlements('pro');
it.each(UPGRADE_OFFER_LINES)('proves $id on Pro and Free', line => {
  expect(line.title + line.detail).not.toMatch(
    /\d|countdown|pre-release pages/i
  );
  const proof = readFileSync(
    resolve(__dirname, '../../..', line.proof),
    'utf8'
  );
  expect(proof).toContain(line.entitlement);
  expect(proof).toContain("getEntitlements('free')");
  expect(proof).toContain("getEntitlements('pro')");
  if (line.entitlement === 'aiWeeklyMessageLimit') {
    const limit = pro.limits.aiWeeklyMessageLimit;
    expect(limit).toBeGreaterThan(free.limits.aiWeeklyMessageLimit);
    expect(RATE_LIMITERS.aiChatWeeklyPro).toMatchObject({
      limit,
      window: '7 d',
    });
    expect(RATE_LIMITERS.aiChatWeeklyFree).toMatchObject({
      limit: free.limits.aiWeeklyMessageLimit,
      window: '7 d',
    });
  } else {
    expect(pro.booleans[line.entitlement]).toBe(true);
    expect(free.booleans[line.entitlement]).toBe(false);
  }
});
it.each([
  [true, 'badge'],
  [false, 'taps'],
] as const)(
  'leads with the badge when it can be had: %s',
  (canRequestBadge, version) => {
    const offer = paywallFor({ canRequestBadge });
    expect(offer.version).toBe(version);
    const ids = UPGRADE_OFFER_LINES.filter(
      line => canRequestBadge || line.id !== 'badge'
    ).map(line => line.id);
    expect(offer.lines.map(line => line.id)).toEqual([
      version,
      ...ids.filter(id => id !== version),
    ]);
  }
);

it('keeps sales tax off by default and discloses it only when added', () => {
  const price = '$12.50';
  const promise =
    'Cancel anytime in Settings > Billing. One full refund per person, if you ask within 30 days after your most recent charge.';
  const standard = `${price} a month until you cancel. ${promise}`;
  expect(paywall.terms(price, 'month')).toBe(standard);
  expect(paywall.terms(price, 'month', 'off')).toBe(standard);
  expect(paywall.terms(price, 'month', 'added')).toBe(
    `${price} a month plus any tax, until you cancel. ${promise}`
  );
});

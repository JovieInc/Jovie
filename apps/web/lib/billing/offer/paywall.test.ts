import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { getEntitlements } from '@/lib/entitlements/registry';
import { RATE_LIMITERS } from '@/lib/rate-limit/config';
import {
  hasFirstWeekOrUpcoming,
  paywall,
  paywallFor,
  UPGRADE_OFFER_LINES,
} from './paywall';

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
  [10, true, true, 'emails'],
  [9, true, true, 'taps'],
  [null, false, true, 'badge'],
  [0, false, false, 'taps'],
  [32, false, false, 'emails'],
] as const)(
  'orders only available benefits for %s emails, release %s, badge %s',
  (emailCount, releaseInWindow, canRequestBadge, version) => {
    const offer = paywallFor({ emailCount, releaseInWindow, canRequestBadge });
    expect(offer.version).toBe(version);
    const ids = UPGRADE_OFFER_LINES.filter(
      line => canRequestBadge || line.id !== 'badge'
    ).map(line => line.id);
    expect(offer.lines.map(line => line.id)).toEqual([
      version,
      ...ids.filter(id => id !== version),
    ]);
    if (version === 'emails') {
      expect(offer.title).toContain(String(emailCount));
      expect(offer.subtitle).toContain(String(emailCount));
    }
  }
);
it('selects taps before launch and through day seven', () => {
  const now = Date.parse('2026-01-09T00:00:00Z');
  for (const [releaseDate, active] of [
    ['2026-01-10', true],
    ['2026-01-02', true],
    ['2026-01-01', false],
  ] as const)
    expect(hasFirstWeekOrUpcoming([{ releaseDate }], now)).toBe(active);
});

it('keeps sales tax off by default and discloses it only when added', () => {
  const price = '$12.50';
  const standard = `${price} monthly until you cancel. No partial refunds.`;
  expect(paywall.terms(price, 'month')).toBe(standard);
  expect(paywall.terms(price, 'month', 'off')).toBe(standard);
  expect(paywall.terms(price, 'month', 'added')).toBe(
    `${price} monthly plus any tax, until you cancel. No partial refunds.`
  );
});

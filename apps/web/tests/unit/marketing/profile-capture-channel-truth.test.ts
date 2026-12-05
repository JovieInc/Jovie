import { describe, expect, it } from 'vitest';
import { PROFILE_STATE_TILES } from '@/data/marketingShowcaseSpecCopy';
import { PUBLIC_PRICING_COMPARISON } from '@/lib/billing/public-pricing-features';

/**
 * TRU-03 (prod audit 2026-11-28): /solutions/artists promised "an email or
 * text" while the public, certified notification row is email only. Marketing
 * may name a capture channel only when a public pricing row names it.
 */
const publicRows = PUBLIC_PRICING_COMPARISON.flatMap(category =>
  category.features.map(feature => feature.name)
);
const smsIsPublic = publicRows.some(name => /\bsms\b|\btext\b/i.test(name));

describe('profile capture channel claims', () => {
  it('names only the notification channels public pricing lists', () => {
    expect(publicRows).toContain(
      'Release notifications (email to your audience)'
    );
    // When SMS becomes a public row, update this test and the copy together.
    expect(smsIsPublic).toBe(false);
    for (const tile of PROFILE_STATE_TILES) {
      expect(`${tile.title} ${tile.body}`).not.toMatch(/\btext\b|\bsms\b/i);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { CAPTURE_CONSENT_COPY } from './notifications-flow-copy';

/**
 * Audience permission model: Jovie sends verified events. Sharing with the
 * artist is a separate opt-in, never bundled into the subscribe consent.
 */
describe('Get Updates consent wording', () => {
  for (const channel of ['email', 'sms'] as const) {
    it(`${channel}: Jovie is the only sender named, no artist sender or bundled artist consent`, () => {
      const copy = CAPTURE_CONSENT_COPY[channel];
      expect(copy).toMatch(/from Jovie/);
      expect(copy).not.toMatch(/(artist|them) and Jovie/i);
      expect(copy).not.toMatch(/from this artist/i);
      expect(copy).not.toMatch(/fan/i);
      expect(copy.length).toBeLessThanOrEqual(channel === 'sms' ? 260 : 140);
    });
  }

  it('keeps unsubscribe language and the standard text-message elements', () => {
    expect(CAPTURE_CONSENT_COPY.email).toMatch(/Unsubscribe anytime/);
    const sms = CAPTURE_CONSENT_COPY.sms;
    for (const required of [
      /recurring automated texts/i,
      /not a condition of purchase/i,
      /Msg frequency varies/i,
      /Msg & data rates may apply/i,
      /HELP/,
      /STOP/,
    ]) {
      expect(sms).toMatch(required);
    }
  });
});

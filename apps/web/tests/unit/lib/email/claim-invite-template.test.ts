import { describe, expect, it } from 'vitest';
import type { ClaimInviteTemplateData } from '@/lib/email/templates/claim-invite';
import {
  getClaimInviteEmail,
  getClaimInviteHtml,
  getClaimInviteSubject,
  getClaimInviteText,
} from '@/lib/email/templates/claim-invite';
import { resolveSafeFirstName } from '@/lib/email/templates/personalization';

const baseData: ClaimInviteTemplateData = {
  creatorName: 'Tom River',
  username: 'tomriver',
  claimToken: 'claim-token-123',
  recipientEmail: 'tom@example.com',
};

describe('claim invite copy', () => {
  it('identifies Jovie as the sender in both formats', () => {
    const { subject, text, html } = getClaimInviteEmail(baseData);

    expect(subject).toBe('Your Jovie profile is ready');
    expect(getClaimInviteSubject(baseData)).toBe(subject);
    expect(text.startsWith('Tom!\n\n')).toBe(true);
    expect(html).toContain('Tom!');
    for (const body of [text, html]) {
      expect(body).toContain('We created a free Jovie profile for you');
      expect(body).toContain('The Jovie team');
      expect(body).not.toMatch(/\bTim\b|\bfounder\b/iu);
    }
    expect(text).toContain(
      'Claim it here: https://jov.ie/claim/claim-token-123'
    );
    expect(text).toContain('https://jov.ie/tomriver');
    expect(html).toContain('href="https://jov.ie/claim/claim-token-123"');
    expect(html).toContain('href="https://jov.ie/tomriver"');
  });

  it('only personalizes with a safe first name', () => {
    expect(resolveSafeFirstName('timwhite', 'timwhite')).toBeNull();
    expect(resolveSafeFirstName('tim_white', 'tim_white')).toBeNull();
    expect(resolveSafeFirstName('tim<3', 'tim<3')).toBeNull();
    expect(resolveSafeFirstName('Tim 💫 White', 'timwhite')).toBeNull();
    expect(
      resolveSafeFirstName('Claireistehbest87', 'claireistehbest87')
    ).toBeNull();
    expect(resolveSafeFirstName('DJ Shadow', 'djshadow')).toBeNull();
    expect(resolveSafeFirstName('Tom River Stone', 'tomriverstone')).toBeNull();
    expect(resolveSafeFirstName('José González', 'josegonzalez')).toBe('José');
    expect(resolveSafeFirstName('Tim White', 'timwhite')).toBe('Tim');
    expect(resolveSafeFirstName('TIM WHITE', 'timwhite')).toBe('Tim');
  });

  it('falls back to a generic greeting when the name looks like a handle', () => {
    const text = getClaimInviteText({
      ...baseData,
      creatorName: 'timwhite',
      username: 'timwhite',
    });
    const html = getClaimInviteHtml({
      ...baseData,
      creatorName: 'timwhite',
      username: 'timwhite',
    });

    expect(text.startsWith('Ayyy!\n\n')).toBe(true);
    expect(text).not.toContain('timwhite!');
    expect(html).toContain('Ayyy!');
    expect(html).not.toContain('timwhite!');
  });

  it('falls back to a generic greeting for symbols, emoji, and smashed names', () => {
    const weirdCases = [
      { creatorName: 'tim<3', username: 'tim<3' },
      { creatorName: 'tim🔥', username: 'timfire' },
      { creatorName: 'Claireistehbest87', username: 'claireistehbest87' },
      { creatorName: 'DJ Shadow', username: 'djshadow' },
    ] as const;

    for (const data of weirdCases) {
      const text = getClaimInviteText({
        ...baseData,
        creatorName: data.creatorName,
        username: data.username,
      });

      expect(text.startsWith('Ayyy!\n\n')).toBe(true);
      expect(text).not.toContain(`${data.creatorName}!`);
    }
  });
});

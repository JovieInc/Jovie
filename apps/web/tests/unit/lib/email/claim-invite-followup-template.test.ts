import { describe, expect, it } from 'vitest';
import type { FollowUpTemplateData } from '@/lib/email/templates/claim-invite-followup';
import {
  getFollowUpEmail,
  getFollowUpHtml,
  getFollowUpText,
} from '@/lib/email/templates/claim-invite-followup';

const buildData = (
  followUpNumber: FollowUpTemplateData['followUpNumber']
): FollowUpTemplateData => ({
  creatorName: 'Tom River',
  username: 'tomriver',
  claimToken: 'claim-token-123',
  recipientEmail: 'tom@example.com',
  followUpNumber,
});

describe('claim invite follow-up copy', () => {
  it.each([
    [1, 'A reminder to claim your Jovie profile'],
    [2, 'Your Jovie profile is still available'],
    [3, 'Final reminder to claim your Jovie profile'],
  ] as const)('uses Jovie copy for follow-up %i', (step, expectedSubject) => {
    const { subject, text, html } = getFollowUpEmail(buildData(step));

    expect(subject).toBe(expectedSubject);
    expect(text.startsWith('Hey Tom,\n\n')).toBe(true);
    expect(text).toContain('The Jovie team');
    expect(html).toContain('Hey Tom,');
    expect(html).toContain('The Jovie team');
    for (const body of [subject, text, html]) {
      expect(body).not.toMatch(/\bTim\b|\bfounder\b/iu);
    }
    expect(text).toContain(
      'Claim it here: https://jov.ie/claim/claim-token-123'
    );
    expect(html).toContain('href="https://jov.ie/claim/claim-token-123"');
    expect(html).not.toContain('href="https://jov.ie/tomriver"');
  });

  it('falls back to a generic greeting in follow-ups when the name looks like a handle', () => {
    const text = getFollowUpText({
      ...buildData(1),
      creatorName: 'timwhite',
      username: 'timwhite',
    });
    const html = getFollowUpHtml({
      ...buildData(1),
      creatorName: 'timwhite',
      username: 'timwhite',
    });

    expect(text.startsWith('Hey,\n\n')).toBe(true);
    expect(text).not.toContain('Hey timwhite,');
    expect(html).toContain('Hey,');
    expect(html).not.toContain('Hey timwhite');
  });
});

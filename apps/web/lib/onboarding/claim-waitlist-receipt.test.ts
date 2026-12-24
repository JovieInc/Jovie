import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/cached', () => ({ getCachedCurrentUser: vi.fn() }));
vi.mock('@/lib/waitlist/access-request', () => ({
  submitWaitlistAccessRequest: vi.fn(),
}));
vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  decideGoldenPathAdmissionForArtist: vi.fn(),
}));
vi.mock('@/lib/waitlist/post-keep-enrichment', () => ({
  mergePostKeepEnrichmentOntoWaitlistEntry: vi.fn(),
}));

import { hasWaitlistIntakeIdentity } from './claim-waitlist-receipt';

const decisionOnlyRows = [
  {
    toolCalls: [
      {
        schemaVersion: 2,
        toolCallId: 'decision-1',
        toolName: 'proposeNextStep',
        state: 'succeeded',
        input: {},
        output: {
          action: 'propose_next_step',
          decision: { kind: 'waitlist', rationale: 'controlled', score: 30 },
        },
        uiHint: 'artifact',
      },
    ],
  },
];

describe('hasWaitlistIntakeIdentity (JOV-17919)', () => {
  it('needs a public link when the artist skipped Spotify and gave no social', () => {
    expect(
      hasWaitlistIntakeIdentity({
        messageRows: decisionOnlyRows,
        enrichment: null,
      })
    ).toBe(false);
  });

  it('accepts the profile link added on the signed-in card, as the receipt writer does', () => {
    expect(
      hasWaitlistIntakeIdentity({
        messageRows: decisionOnlyRows,
        enrichment: {
          platform: 'instagram',
          socialUrl: 'https://www.instagram.com/dogfood-artist',
        },
      })
    ).toBe(true);
  });

  it('ignores a link outside the Instagram and TikTok allowlist', () => {
    expect(
      hasWaitlistIntakeIdentity({
        messageRows: decisionOnlyRows,
        enrichment: { platform: null, socialUrl: 'https://example.com/me' },
      })
    ).toBe(false);
  });
});

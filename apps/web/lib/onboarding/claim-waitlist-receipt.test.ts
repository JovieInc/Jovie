import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/cached', () => ({ getCachedCurrentUser: vi.fn() }));
vi.mock('@/lib/waitlist/access-request', () => ({
  submitWaitlistAccessRequest: vi.fn(),
}));
vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  readGoldenPathTurnContext: vi.fn(),
}));
vi.mock('@/lib/waitlist/post-keep-enrichment', () => ({
  mergePostKeepEnrichmentOntoWaitlistEntry: vi.fn(),
}));

import { getCachedCurrentUser } from '@/lib/auth/cached';
import { submitWaitlistAccessRequest } from '@/lib/waitlist/access-request';
import { readGoldenPathTurnContext } from '@/lib/waitlist/golden-path-admission.server';
import {
  createWaitlistReceiptOrThrow,
  hasWaitlistIntakeIdentity,
} from './claim-waitlist-receipt';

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

describe('whose sign-up uses one of the daily places', () => {
  it.each([
    ['tester@jov.ie', true, true],
    ['tester@jov.ie', false, false],
    ['artist+test@gmail.com', true, false],
  ])('%s, verified %s: our own account %s', async (email, verified, own) => {
    vi.mocked(getCachedCurrentUser).mockResolvedValue({
      fullName: 'Test Artist',
      emailVerified: verified,
      primaryEmailAddress: { emailAddress: email },
    } as unknown as Awaited<ReturnType<typeof getCachedCurrentUser>>);
    vi.mocked(readGoldenPathTurnContext).mockResolvedValue({
      verdict: 'ELIGIBLE',
      holdReason: own ? null : 'hold_capacity_full',
    });
    vi.mocked(submitWaitlistAccessRequest).mockResolvedValue({
      entryId: 'entry-1',
      status: 'approved',
      outcome: 'accepted',
    });

    await createWaitlistReceiptOrThrow({
      appUserId: 'user-1',
      messageRows: [],
      enrichment: {
        platform: 'instagram',
        socialUrl: 'https://www.instagram.com/dogfood-artist',
      },
    });

    expect(readGoldenPathTurnContext).toHaveBeenLastCalledWith({
      waitForChecks: true,
      isOwnAccount: own,
    });
    expect(submitWaitlistAccessRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({
        isOwnAccount: own,
        goldenPathAdmission: own
          ? { admit: true, reason: 'admit_resolved_artist' }
          : { admit: false, reason: 'hold_capacity_full' },
      })
    );
  });
});

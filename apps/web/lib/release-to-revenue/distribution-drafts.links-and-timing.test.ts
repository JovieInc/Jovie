import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockDb,
  mockCheckLink,
  mockGetRelease,
  mockSendOutboundSms,
  mockRequireAuth,
} = vi.hoisted(() => ({
  mockDb: { select: vi.fn(), update: vi.fn() },
  mockCheckLink: vi.fn(),
  mockGetRelease: vi.fn(),
  mockSendOutboundSms: vi.fn(),
  mockRequireAuth: vi.fn(),
}));

vi.mock('./link-check', () => ({ checkLink: mockCheckLink }));

vi.mock('@/lib/discography/queries', () => ({
  getReleaseForProfileById: mockGetRelease,
}));

vi.mock('@/lib/connectors/workflows/outcome-attribution', () => ({
  recordWorkflowRunOutcome: vi.fn(),
}));

vi.mock('@/lib/db/queries/analytics', () => ({
  listConsentedSmsRecipientPhones: vi.fn(async () => ['+15551234567']),
}));

vi.mock('@/lib/notifications/providers/sms/outbound-sms', () => ({
  isOutboundSmsEnabled: () => true,
  isOutboundSmsConfigured: () => true,
  sendOutboundSms: mockSendOutboundSms,
}));

vi.mock('@/lib/notifications/sms-suppression', () => ({
  isPhoneSmsSuppressed: vi.fn(async () => ({
    suppressed: false,
    reason: null,
  })),
}));

vi.mock('@/lib/notifications/suppression', () => ({ logDelivery: vi.fn() }));

vi.mock('@/lib/db', () => ({ db: mockDb }));

vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_PROFILE_URL: 'https://jov.ie' },
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: mockRequireAuth }));

vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import { lintCopy } from '@jovie/copy';
import { handleDistributionDraftDecision } from './distribution-draft-decision-route';
import {
  approveDistributionDraft,
  buildDistributionDrafts,
  generateDistributionDraftsForRun,
  rejectDistributionDraft,
} from './distribution-drafts';
import type {
  ReleaseDistributionDraft,
  ReleaseToRevenueRunStepOutputs,
} from './types';
import { RELEASE_TO_REVENUE_WORKFLOW_KIND } from './types';

const NOW = new Date('2026-06-22T12:00:00.000Z');
const RELEASE_PAGE = 'https://jov.ie/tim/neon-sky';
const MERCH_PAGE = 'https://jov.ie/tim/merch/card-1';
const SPOTIFY = 'https://open.spotify.com/album/neon';

const stepOutputs: ReleaseToRevenueRunStepOutputs = {
  releaseId: 'release-1',
  triggerSource: 'catalog',
  triggeredAt: '2026-06-20T08:00:00.000Z',
  designPartner: {
    creatorUsername: 'tim',
    creatorProfileId: 'profile-1',
    userId: 'user-1',
    store: { provider: 'printful', scope: 'default' },
    socialAccount: { platform: 'instagram', handle: 'timwhite' },
    smsListId: 'design-partner-sms-fans',
  },
  release: {
    releaseId: 'release-1',
    title: 'Neon Sky',
    artworkUrl: null,
    slug: 'neon-sky',
    smartLinkPath: '/tim/neon-sky',
    links: [{ providerId: 'spotify', url: SPOTIFY }],
  },
};

function answerLinks(answers: Record<string, string>) {
  mockCheckLink.mockImplementation(
    async (url: string) => answers[url] ?? 'broken'
  );
}

function bodies(drafts: { items: readonly ReleaseDistributionDraft[] } | null) {
  return drafts?.items.map(item => item.body) ?? [];
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  answerLinks({ [RELEASE_PAGE]: 'working', [MERCH_PAGE]: 'working' });
  mockGetRelease.mockResolvedValue({
    releaseDate: '2026-06-20T00:00:00.000Z',
  });
  mockSendOutboundSms.mockResolvedValue({
    success: true,
    providerMessageId: 'SM_1',
    status: 'queued',
  });
  mockRequireAuth.mockResolvedValue({ userId: 'user-1', error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('drafting', () => {
  it('leaves merch out everywhere when the store step was skipped', async () => {
    const drafts = await generateDistributionDraftsForRun({
      stepOutputs,
      storeListing: { merchCardIds: [], status: 'connect-not-ready' },
    });

    expect(drafts?.merchDropLink).toBeNull();
    expect(drafts?.items.map(item => item.variant)).toEqual([
      'announcement',
      'listen_cta',
      'sms_blast',
    ]);
    for (const body of bodies(drafts)) {
      expect(body).not.toMatch(/merch/i);
      expect(body).toContain(RELEASE_PAGE);
    }
  });

  it('leaves merch out when the store cannot sell, even with a listed item', async () => {
    const drafts = await generateDistributionDraftsForRun({
      stepOutputs,
      storeListing: { merchCardIds: ['card-1'], status: 'connect-not-ready' },
    });

    expect(drafts?.merchDropLink).toBeNull();
  });

  it('never links to a merch page that is missing', async () => {
    answerLinks({ [RELEASE_PAGE]: 'working' });

    const drafts = await generateDistributionDraftsForRun({
      stepOutputs,
      storeListing: { merchCardIds: ['card-1'] },
    });

    expect(bodies(drafts).join(' ')).not.toMatch(/merch/i);
  });

  it('links to the first listed item whose page works', async () => {
    const drafts = await generateDistributionDraftsForRun({
      stepOutputs,
      storeListing: { merchCardIds: ['card-0', 'card-1'] },
    });

    expect(drafts?.merchDropLink).toBe(MERCH_PAGE);
    expect(drafts?.items).toHaveLength(4);
  });

  it('uses a streaming link when the release page is missing', async () => {
    answerLinks({ [SPOTIFY]: 'working' });

    const drafts = await generateDistributionDraftsForRun({
      stepOutputs,
      storeListing: { merchCardIds: [] },
    });

    expect(drafts?.releaseLink).toBe(SPOTIFY);
  });

  it('drafts nothing when no release link works', async () => {
    answerLinks({});

    expect(
      await generateDistributionDraftsForRun({
        stepOutputs,
        storeListing: { merchCardIds: [] },
      })
    ).toBeNull();
  });

  it.each([
    ['2026-06-20T00:00:00.000Z', /out now/, /coming soon/],
    ['2024-06-21T00:00:00.000Z', /Listen to/, /out now|is live|coming soon/],
    [undefined, /Listen to/, /out now|is live|coming soon/],
    ['2026-07-10T00:00:00.000Z', /coming soon/, /out now|is live|listen/i],
  ])(
    'words a release dated %s truthfully',
    async (releaseDate, says, never) => {
      mockGetRelease.mockResolvedValue({ releaseDate });

      const drafts = await generateDistributionDraftsForRun({
        stepOutputs,
        storeListing: { merchCardIds: [] },
      });

      expect(bodies(drafts).join('\n')).toMatch(says);
      expect(bodies(drafts).join('\n')).not.toMatch(never);
      for (const body of bodies(drafts)) {
        expect(lintCopy(body, { register: 'customer-voice' }).blocking).toEqual(
          []
        );
      }
    }
  );
});

describe('approval', () => {
  let saved: ReleaseToRevenueRunStepOutputs;

  function storeRun(
    timing: 'new' | 'upcoming' | 'anytime',
    change: Partial<ReleaseDistributionDraft> = {},
    outputs: Partial<ReleaseToRevenueRunStepOutputs> = {}
  ) {
    const drafts = buildDistributionDrafts({
      releaseTitle: 'Neon Sky',
      releaseLink: RELEASE_PAGE,
      merchDropLink: MERCH_PAGE,
      platform: 'instagram',
      timing,
    });
    saved = {
      ...stepOutputs,
      ...outputs,
      distributionDrafts: {
        ...drafts,
        items: drafts.items.map(item => ({ ...item, ...change })),
      },
    };
    mockDb.select.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [
            {
              id: 'run-1',
              kind: RELEASE_TO_REVENUE_WORKFLOW_KIND,
              userId: 'user-1',
              status: 'waiting_for_approval',
              stepOutputs: saved,
            },
          ],
        }),
      }),
    }));
    mockDb.update.mockImplementation(() => ({
      set: (values: { stepOutputs: ReleaseToRevenueRunStepOutputs }) => {
        saved = values.stepOutputs;
        return { where: async () => undefined };
      },
    }));
  }

  function savedDraft(variant: ReleaseDistributionDraft['variant']) {
    return saved.distributionDrafts!.items.find(
      item => item.variant === variant
    )!;
  }

  function decision(variant: ReleaseDistributionDraft['variant']) {
    return {
      runId: 'run-1',
      draftId: savedDraft(variant).id,
      userId: 'user-1',
    };
  }

  it('sends a draft that is still true', async () => {
    storeRun('new');

    const result = await approveDistributionDraft(decision('sms_blast'));

    expect(result).toMatchObject({ ok: true, draft: { status: 'dispatched' } });
    expect(mockSendOutboundSms).toHaveBeenCalledTimes(1);
  });

  it.each(['announcement', 'merch_teaser', 'listen_cta', 'sms_blast'] as const)(
    'holds the %s draft and sends nothing when its link is dead',
    async variant => {
      storeRun('new');
      answerLinks({});

      const result = await approveDistributionDraft(decision(variant));

      expect(result).toMatchObject({
        ok: false,
        code: 'held',
        hold: { code: 'link-broken' },
        runStatus: 'waiting_for_approval',
      });
      expect(savedDraft(variant)).toMatchObject({
        status: 'pending',
        hold: {
          reason: expect.stringContaining('does not open a working page'),
          checkedAt: NOW.toISOString(),
        },
      });
      expect(savedDraft(variant).delivery).toBeUndefined();
      expect(mockSendOutboundSms).not.toHaveBeenCalled();
    }
  );

  it('names the dead merch link when only that one is dead', async () => {
    storeRun('new');
    answerLinks({ [RELEASE_PAGE]: 'working' });

    await approveDistributionDraft(decision('sms_blast'));

    expect(savedDraft('sms_blast').hold?.reason).toBe(
      `${MERCH_PAGE} does not open a working page. Nothing was sent. Approve again once the page works, or reject this draft.`
    );
  });

  it('holds when a link gives no answer', async () => {
    storeRun('new');
    answerLinks({ [RELEASE_PAGE]: 'unknown', [MERCH_PAGE]: 'working' });

    await approveDistributionDraft(decision('sms_blast'));

    expect(savedDraft('sms_blast').hold?.code).toBe('link-unchecked');
    expect(mockSendOutboundSms).not.toHaveBeenCalled();
  });

  it('holds "out now" weeks after release day', async () => {
    storeRun('new');
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z'));

    await approveDistributionDraft(decision('sms_blast'));

    expect(savedDraft('sms_blast').hold).toMatchObject({
      code: 'timing-out-of-date',
      reason:
        'This draft says "Neon Sky" is new, but it came out on June 20, 2026. Nothing was sent. Reject this draft.',
    });
    expect(mockSendOutboundSms).not.toHaveBeenCalled();
  });

  it.each([
    ['new', '2026-07-10T00:00:00.000Z', 'its release date is July 10, 2026'],
    ['new', undefined, 'no release date'],
    ['anytime', '2026-07-10T00:00:00.000Z', 'its release date is'],
    ['upcoming', '2026-06-20T00:00:00.000Z', 'already out'],
  ] as const)(
    'holds %s wording when the release date is now %s',
    async (timing, releaseDate, reason) => {
      storeRun(timing);
      mockGetRelease.mockResolvedValue({ releaseDate });

      await approveDistributionDraft(decision('announcement'));

      expect(savedDraft('announcement').hold?.reason).toContain(reason);
    }
  );

  it('holds when the release has left the catalog', async () => {
    storeRun('new');
    mockGetRelease.mockResolvedValue(null);

    await approveDistributionDraft(decision('sms_blast'));

    expect(savedDraft('sms_blast').hold?.code).toBe('release-missing');
    expect(mockSendOutboundSms).not.toHaveBeenCalled();
  });

  it('dates a manual release from the day it was triggered', async () => {
    storeRun('new', {}, { releaseId: null, triggerSource: 'manual' });
    expect(await approveDistributionDraft(decision('sms_blast'))).toMatchObject(
      { ok: true }
    );

    storeRun('new', {}, { releaseId: null, triggerSource: 'manual' });
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z'));
    expect(await approveDistributionDraft(decision('sms_blast'))).toMatchObject(
      { ok: false, code: 'held' }
    );
    expect(mockGetRelease).not.toHaveBeenCalled();
  });

  it('checks a retried approval again before sending', async () => {
    storeRun('new', { status: 'approved', payloadDigest: 'digest' });
    answerLinks({});

    const result = await approveDistributionDraft(decision('sms_blast'));

    expect(result).toMatchObject({ ok: false, code: 'held' });
    expect(savedDraft('sms_blast').status).toBe('pending');
    expect(savedDraft('sms_blast').payloadDigest).toBeUndefined();
    expect(mockSendOutboundSms).not.toHaveBeenCalled();
  });

  it('sends a held draft once its page works, and clears the hold', async () => {
    storeRun('new');
    answerLinks({});
    await approveDistributionDraft(decision('sms_blast'));
    answerLinks({ [RELEASE_PAGE]: 'working', [MERCH_PAGE]: 'working' });

    const result = await approveDistributionDraft(decision('sms_blast'));

    expect(result).toMatchObject({ ok: true, draft: { status: 'dispatched' } });
    expect(savedDraft('sms_blast').hold).toBeUndefined();
    expect(mockSendOutboundSms).toHaveBeenCalledTimes(1);
  });

  it('can reject a held draft', async () => {
    storeRun('new');
    answerLinks({});
    await approveDistributionDraft(decision('sms_blast'));

    expect(await rejectDistributionDraft(decision('sms_blast'))).toMatchObject({
      ok: true,
      draft: { status: 'rejected' },
    });
  });

  it('does not send twice when another approval lands during the check', async () => {
    storeRun('new');
    const input = decision('sms_blast');
    mockCheckLink.mockImplementation(async () => {
      saved = {
        ...saved,
        distributionDrafts: {
          ...saved.distributionDrafts!,
          items: saved.distributionDrafts!.items.map(item => ({
            ...item,
            status: 'dispatched' as const,
          })),
        },
      };
      return 'working';
    });

    expect(await approveDistributionDraft(input)).toEqual({
      ok: false,
      code: 'already-decided',
    });
    expect(mockSendOutboundSms).not.toHaveBeenCalled();
  });

  it('answers a held approval with the reason', async () => {
    storeRun('new');
    answerLinks({});
    const { runId, draftId } = decision('announcement');

    const response = await handleDistributionDraftDecision({
      runId,
      draftId,
      decide: approveDistributionDraft,
      route: '/approve',
      actionLabel: 'approve',
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: 'held',
      reason: expect.stringContaining('does not open a working page'),
      draft: { id: draftId, status: 'pending' },
      runStatus: 'waiting_for_approval',
    });
  });
});

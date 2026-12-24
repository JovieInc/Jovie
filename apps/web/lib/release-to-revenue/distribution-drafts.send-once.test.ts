// @vitest-environment node
/**
 * One approval sends a draft at most once, on real PostgreSQL (PGlite with the
 * production migrations) and fake senders. Nothing here reaches a provider.
 */
import type { PGlite } from '@electric-sql/pglite';
import type { SQL } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { workflowRuns } from '@/lib/db/schema/connectors';
import {
  createMigratedPglite,
  insertRow,
  type RaceDb,
} from '@/tests/helpers/ledger-race-pglite';

const { holder, mockSend, mockLogDelivery, mockOutcome } = vi.hoisted(() => ({
  holder: { db: null as unknown },
  mockSend: vi.fn(),
  mockLogDelivery: vi.fn(),
  mockOutcome: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock('./draft-readiness', () => ({
  findDraftHold: vi.fn(async () => null),
}));
vi.mock('@/lib/connectors/workflows/outcome-attribution', () => ({
  recordWorkflowRunOutcome: mockOutcome,
}));
vi.mock('@/lib/db/queries/analytics', () => ({
  listConsentedSmsRecipientPhones: vi.fn(async () => [
    '+15550000001',
    '+15550000002',
    '+15550000003',
  ]),
}));
vi.mock('@/lib/notifications/providers/sms/outbound-sms', () => ({
  isOutboundSmsEnabled: () => true,
  isOutboundSmsConfigured: () => true,
  sendOutboundSms: mockSend,
}));
vi.mock('@/lib/notifications/sms-suppression', () => ({
  isPhoneSmsSuppressed: vi.fn(async () => ({
    suppressed: false,
    reason: null,
  })),
}));
vi.mock('@/lib/notifications/suppression', () => ({
  logDelivery: mockLogDelivery,
}));

import {
  approveDistributionDraft,
  rejectDistributionDraft,
} from './distribution-drafts';
import { buildDistributionDrafts } from './draft-generation';
import { linkMerchCardToReleaseRun } from './store-listing';
import type {
  ReleaseDistributionDraft,
  ReleaseToRevenueRunStepOutputs,
} from './types';
import { RELEASE_TO_REVENUE_WORKFLOW_KIND } from './types';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const FANS = ['+15550000001', '+15550000002', '+15550000003'];
const UNCONFIRMED = {
  ok: false,
  code: 'held',
  hold: { code: 'send-unconfirmed' },
};

let client: PGlite;
let db: RaceDb;
let runId: string;
let textsTo: string[];

beforeAll(async () => {
  ({ client, db } = await createMigratedPglite());
}, 120_000);

afterAll(async () => client?.close());

async function readRun() {
  const { rows } = await client.query<{
    status: string;
    step_outputs: ReleaseToRevenueRunStepOutputs;
  }>('select status, step_outputs from workflow_runs where id = $1', [runId]);
  const [row] = rows;
  if (!row) throw new Error('run is missing');
  return row;
}

async function readDraft(
  variant: ReleaseDistributionDraft['variant'] = 'sms_blast'
): Promise<ReleaseDistributionDraft> {
  const { step_outputs } = await readRun();
  const draft = step_outputs.distributionDrafts?.items.find(
    item => item.variant === variant
  );
  if (!draft) throw new Error(`no ${variant} draft`);
  return draft;
}

async function decision(variant?: ReleaseDistributionDraft['variant']) {
  return { runId, draftId: (await readDraft(variant)).id, userId: USER_ID };
}

beforeEach(async () => {
  vi.clearAllMocks();
  holder.db = db;
  textsTo = [];
  mockLogDelivery.mockResolvedValue(undefined);
  mockOutcome.mockResolvedValue(null);
  mockSend.mockImplementation(async ({ to }: { to: string }) => {
    textsTo.push(to);
    // A round trip, so every racing approval is in flight at once.
    await client.query('select 1');
    return { success: true, providerMessageId: `SM_${to}`, status: 'queued' };
  });

  runId = crypto.randomUUID();
  const stepOutputs: ReleaseToRevenueRunStepOutputs = {
    releaseId: 'release-1',
    triggerSource: 'catalog',
    triggeredAt: '2026-06-20T08:00:00.000Z',
    designPartner: {
      creatorUsername: 'tim',
      creatorProfileId: 'profile-1',
      userId: USER_ID,
      store: { provider: 'printful', scope: 'default' },
      socialAccount: { platform: 'instagram', handle: 'timwhite' },
      smsListId: 'design-partner-sms-fans',
    },
    release: {
      releaseId: 'release-1',
      title: 'Neon Sky',
      artworkUrl: null,
      links: [],
    },
    distributionDrafts: buildDistributionDrafts({
      releaseTitle: 'Neon Sky',
      releaseLink: 'https://jov.ie/tim/neon-sky',
      merchDropLink: 'https://jov.ie/tim/merch/card-1',
      platform: 'instagram',
    }),
  };
  await insertRow(client, 'workflow_runs', {
    id: runId,
    kind: RELEASE_TO_REVENUE_WORKFLOW_KIND,
    user_id: USER_ID,
    status: 'waiting_for_approval',
    step_outputs: stepOutputs,
  });
});

describe('approving a draft sends it at most once', () => {
  it('texts each fan once when eight approvals land at the same moment', async () => {
    const input = await decision();

    const results = await Promise.all(
      Array.from({ length: 8 }, () => approveDistributionDraft(input))
    );

    expect(textsTo.sort()).toEqual(FANS);
    expect(results.filter(result => result.ok)).toHaveLength(1);
    expect(await readDraft()).toMatchObject({
      status: 'dispatched',
      delivery: { acceptedRecipients: 3 },
    });
    expect((await readDraft()).hold).toBeUndefined();
  });

  it('does not send again on a second tap while the first is still sending', async () => {
    const input = await decision();
    let secondTap: unknown;
    mockSend.mockImplementation(async ({ to }: { to: string }) => {
      textsTo.push(to);
      if (textsTo.length === 1) {
        secondTap = await approveDistributionDraft(input);
      }
      return { success: true, providerMessageId: `SM_${to}` };
    });

    expect(await approveDistributionDraft(input)).toMatchObject({ ok: true });
    expect(secondTap).toMatchObject(UNCONFIRMED);
    expect(textsTo).toEqual(FANS);
  });

  it('holds a send that died partway, and never sends it again', async () => {
    const input = await decision();
    // The process dies after the provider took the first text: the call never
    // returns and nothing after it runs.
    const died = new Promise<void>(resolve => {
      mockSend.mockImplementation(({ to }: { to: string }) => {
        textsTo.push(to);
        resolve();
        return new Promise(() => undefined);
      });
    });
    void approveDistributionDraft(input);
    await died;

    expect(await readDraft()).toMatchObject({
      status: 'approved',
      hold: {
        code: 'send-unconfirmed',
        reason: expect.stringContaining('will not be sent again'),
      },
    });
    expect(await approveDistributionDraft(input)).toMatchObject(UNCONFIRMED);
    expect(await rejectDistributionDraft(input)).toEqual({
      ok: false,
      code: 'already-decided',
    });
    expect(textsTo).toEqual([FANS[0]]);
    expect((await readRun()).status).toBe('waiting_for_approval');
  });

  it('holds when every text went out but the result could not be saved', async () => {
    const input = await decision();
    mockSend.mockImplementation(async ({ to }: { to: string }) => {
      textsTo.push(to);
      holder.db = {
        update: () => {
          throw new Error('connection lost');
        },
      };
      return { success: true, providerMessageId: `SM_${to}` };
    });

    expect(await approveDistributionDraft(input)).toMatchObject(UNCONFIRMED);
    holder.db = db;
    expect(await approveDistributionDraft(input)).toMatchObject(UNCONFIRMED);
    expect(textsTo).toEqual(FANS);
    expect((await readDraft()).hold?.code).toBe('send-unconfirmed');
  });

  it('says a timed-out text may have gone out, and does not retry it', async () => {
    const input = await decision();
    mockSend.mockImplementation(async ({ to }: { to: string }) => {
      textsTo.push(to);
      return {
        success: false,
        error: 'Twilio timed out after 8000ms',
        retryable: true,
      };
    });

    await approveDistributionDraft(input);

    expect(await readDraft()).toMatchObject({
      status: 'failed',
      hold: { code: 'send-unconfirmed' },
    });
    expect(await approveDistributionDraft(input)).toEqual({
      ok: false,
      code: 'already-decided',
    });
    expect(textsTo).toEqual(FANS);
  });

  it('keeps one answer when approve and reject land at the same moment', async () => {
    const input = await decision();

    const [approved, rejected] = await Promise.all([
      approveDistributionDraft(input),
      rejectDistributionDraft(input),
    ]);

    expect([approved.ok, rejected.ok].filter(Boolean)).toHaveLength(1);
    expect(textsTo).toEqual(approved.ok ? FANS : []);
    expect((await readDraft()).status).toBe(
      approved.ok ? 'dispatched' : 'rejected'
    );
  });
});

describe('changes elsewhere in the run', () => {
  it('keeps every result when all four drafts are decided at the same moment', async () => {
    const inputs = await Promise.all(
      (
        ['announcement', 'merch_teaser', 'listen_cta', 'sms_blast'] as const
      ).map(decision)
    );

    const results = await Promise.all(inputs.map(approveDistributionDraft));

    expect(results.every(result => result.ok)).toBe(true);
    const run = await readRun();
    expect(run.status).toBe('completed');
    expect(
      run.step_outputs.distributionDrafts?.items.map(item => item.status)
    ).toEqual([
      'undeliverable',
      'undeliverable',
      'undeliverable',
      'dispatched',
    ]);
    expect(textsTo).toEqual(FANS);
    expect(mockOutcome).toHaveBeenCalledTimes(1);
  });

  it('does not reopen a sent draft when a merch item is linked meanwhile', async () => {
    const input = await decision();

    let sent: unknown;
    // The approval runs in full between the link's read and its write.
    holder.db = {
      select: (columns: { id: typeof workflowRuns.id }) => ({
        from: (table: typeof workflowRuns) => ({
          where: (condition: SQL) => ({
            limit: async (count: number) => {
              const rows = await db
                .select(columns)
                .from(table)
                .where(condition)
                .limit(count);
              holder.db = db;
              sent = await approveDistributionDraft(input);
              return rows;
            },
          }),
        }),
      }),
    };
    await linkMerchCardToReleaseRun({
      workflowRunId: runId,
      merchCardId: 'card-9',
    });

    expect(sent).toMatchObject({ ok: true });
    expect((await readDraft()).status).toBe('dispatched');
    expect((await readRun()).step_outputs.storeListing).toEqual({
      merchCardIds: ['card-9'],
    });
    expect(textsTo).toEqual(FANS);
  });
});

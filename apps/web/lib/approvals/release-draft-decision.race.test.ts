// @vitest-environment node
/**
 * The inbox and the releases page answering one fan text together send it at
 * most once, on real PostgreSQL (PGlite with the production migrations) and
 * fake senders. Nothing here reaches a provider.
 */
import type { PGlite } from '@electric-sql/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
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
vi.mock('@/lib/release-to-revenue/draft-readiness', () => ({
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

vi.mock('./queue.server', () => ({ approvalQueue: {} }));

import { approveDistributionDraft } from '@/lib/release-to-revenue/distribution-drafts';
import { buildDistributionDrafts } from '@/lib/release-to-revenue/draft-generation';
import type {
  ReleaseDistributionDraft,
  ReleaseToRevenueRunStepOutputs,
} from '@/lib/release-to-revenue/types';
import { RELEASE_TO_REVENUE_WORKFLOW_KIND } from '@/lib/release-to-revenue/types';
import { decideReleaseDraftAtSource } from './release-draft-decision.server';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const FANS = ['+15550000001', '+15550000002', '+15550000003'];

let client: PGlite;
let db: RaceDb;
let runId: string;
let textsTo: string[];

beforeAll(async () => {
  ({ client, db } = await createMigratedPglite());
}, 120_000);

afterAll(async () => client?.close());

async function readText(): Promise<ReleaseDistributionDraft> {
  const { rows } = await client.query<{
    step_outputs: ReleaseToRevenueRunStepOutputs;
  }>('select step_outputs from workflow_runs where id = $1', [runId]);
  const draft = rows[0]?.step_outputs.distributionDrafts?.items.find(
    item => item.variant === 'sms_blast'
  );
  if (!draft) throw new Error('no text draft');
  return draft;
}

function fromInbox(draftId: string) {
  return decideReleaseDraftAtSource({
    id: `${runId}:${draftId}`,
    revision: 'r',
    decision: 'approve',
    decidedBy: USER_ID,
    note: null,
  });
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

describe('inbox and releases page approving one fan text', () => {
  it('texts each fan once when four inbox and four releases-page approves race', async () => {
    const draftId = (await readText()).id;
    const input = { runId, draftId, userId: USER_ID };

    const results = await Promise.all([
      ...Array.from({ length: 4 }, () => fromInbox(draftId)),
      ...Array.from({ length: 4 }, () => approveDistributionDraft(input)),
    ]);

    expect(textsTo.sort()).toEqual(FANS);
    const inbox = results.slice(0, 4);
    // Every inbox answer stands as the artist's accept; none says nothing was sent.
    expect(
      inbox.every(
        result => 'outcome' in result && result.outcome === 'recorded'
      )
    ).toBe(true);
    expect(await readText()).toMatchObject({
      status: 'dispatched',
      delivery: { acceptedRecipients: 3 },
    });
  });

  it('does not text again when the inbox approves during a releases-page send', async () => {
    const draftId = (await readText()).id;
    let inboxAnswer: unknown;
    mockSend.mockImplementation(async ({ to }: { to: string }) => {
      textsTo.push(to);
      if (textsTo.length === 1) inboxAnswer = await fromInbox(draftId);
      return { success: true, providerMessageId: `SM_${to}` };
    });

    expect(
      await approveDistributionDraft({ runId, draftId, userId: USER_ID })
    ).toMatchObject({ ok: true });
    expect(inboxAnswer).toEqual({ outcome: 'recorded', duplicate: true });
    expect(textsTo).toEqual(FANS);
  });

  it('records the accept and never resends after a send that died partway', async () => {
    const draftId = (await readText()).id;
    mockSend.mockImplementation(async ({ to }: { to: string }) => {
      textsTo.push(to);
      if (textsTo.length === 2) throw new Error('provider went away');
      return { success: true, providerMessageId: `SM_${to}` };
    });

    expect(await fromInbox(draftId)).toEqual({
      outcome: 'recorded',
      duplicate: false,
    });
    const sent = textsTo.length;
    expect(await fromInbox(draftId)).toEqual({
      outcome: 'recorded',
      duplicate: true,
    });
    expect(textsTo).toHaveLength(sent);
    expect((await readText()).hold?.code).toBe('send-unconfirmed');
  });
});

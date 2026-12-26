import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { captureCustomerVoice } from './capture.server';
import { recordCustomerVoiceStage } from './record.server';
import { remindUnansweredSupportMail } from './support-follow-up.server';

const mocks = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  fileCard: vi.fn(),
  afterResponse: vi.fn(),
  critical: vi.fn(),
  fetchSummer: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  mocks.client = new PGlite();
  mocks.db = drizzle(mocks.client);
  return { db: mocks.db };
});

vi.mock('@/lib/ovie/summer-card-filing.server', () => ({
  fileSummerCard: mocks.fileCard,
}));
vi.mock('@/lib/ovie/summer-shadow-client', () => ({
  fetchSummerShadow: mocks.fetchSummer,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mocks.critical,
  captureError: vi.fn(),
}));
vi.mock('./after-response', () => ({ runAfterResponse: mocks.afterResponse }));

const mail = {
  channel: 'email',
  text: 'Synthetic mail body.',
  receivedAt: new Date('2026-12-25T14:00:00.000Z'),
  replyTo: 'fixture@example.test',
  supportReceiptId: 'resend-fixture',
} as const;

beforeAll(async () => {
  await mocks.client.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY, email text);
    CREATE TABLE feedback_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid,
      message text NOT NULL,
      source text NOT NULL,
      status text NOT NULL,
      context jsonb NOT NULL,
      message_id text,
      conversation_id uuid,
      turn_id uuid,
      tool_call_id text,
      tool_name text,
      model_used text,
      plan text,
      vote text,
      classification text,
      disposition text,
      fingerprint text,
      dismissed_at timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);
}, 30_000);

afterAll(async () => mocks.client.close());

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.fileCard.mockResolvedValue({ outcome: 'created' });
  await mocks.client.exec('DELETE FROM feedback_items');
});

describe('support mail receipts', () => {
  it('files a founder inbox card before handoff and uses the same IDs on provider retry', async () => {
    const received = await captureCustomerVoice(mail);
    const retried = await captureCustomerVoice(mail);
    expect(received?.id).toBeDefined();
    expect(retried).toEqual(received);
    expect(
      await mocks.db.select({ id: feedbackItems.id }).from(feedbackItems)
    ).toHaveLength(1);

    const id = received!.id;
    expect(mocks.fileCard).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: `support-mail-${id}`,
        kind: 'decision',
        defaultDecision: 'none',
        recipient: null,
      })
    );
    expect(mocks.fileCard.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.afterResponse.mock.invocationCallOrder[0]
    );
    expect(mocks.fetchSummer).not.toHaveBeenCalled();
  });

  it('makes the webhook retry when the card cannot be filed', async () => {
    mocks.fileCard.mockRejectedValueOnce(new Error('fixture write failure'));
    const first = await captureCustomerVoice(mail);
    expect(first).toBeNull();
    expect(mocks.afterResponse).not.toHaveBeenCalled();
    expect(await captureCustomerVoice(mail)).toEqual({
      id: expect.any(String),
    });
    expect(
      await mocks.db.select({ id: feedbackItems.id }).from(feedbackItems)
    ).toHaveLength(1);
  });

  it('reminds once after three hours and skips answered and automated mail', async () => {
    const unanswered = await captureCustomerVoice(mail);
    const answered = await captureCustomerVoice({
      ...mail,
      supportReceiptId: 'answered',
    });
    await captureCustomerVoice({
      ...mail,
      supportReceiptId: 'automatic',
      supportAutomated: true,
    });
    expect(unanswered?.id).toBeDefined();
    expect(answered?.id).toBeDefined();
    await mocks.db.update(feedbackItems).set({ createdAt: mail.receivedAt });
    await recordCustomerVoiceStage(answered!.id, 'sent');
    mocks.fileCard.mockClear();

    await expect(
      remindUnansweredSupportMail(new Date('2026-12-25T16:59:59Z'))
    ).resolves.toEqual({
      reminded: 0,
      failed: 0,
    });
    const due = new Date('2026-12-25T17:00:00Z');
    await expect(remindUnansweredSupportMail(due)).resolves.toEqual({
      reminded: 1,
      failed: 0,
    });
    expect(mocks.fileCard).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        idempotencyKey: `support-mail-reminder-${unanswered!.id}`,
        defaultDecision: 'none',
      })
    );
    const [row] = await mocks.db
      .select({ context: feedbackItems.context })
      .from(feedbackItems)
      .where(eq(feedbackItems.id, unanswered!.id));
    expect(row?.context).toMatchObject({
      customerVoice: { stages: { support_reminded: due.toISOString() } },
    });
    await expect(remindUnansweredSupportMail(due)).resolves.toEqual({
      reminded: 0,
      failed: 0,
    });
  });

  it('alerts on reminder failure without putting mail content in the alert', async () => {
    const received = await captureCustomerVoice(mail);
    await mocks.db.update(feedbackItems).set({ createdAt: mail.receivedAt });
    mocks.fileCard.mockRejectedValueOnce(new Error(mail.text));
    const due = new Date('2026-12-25T17:00:00Z');
    await expect(remindUnansweredSupportMail(due)).resolves.toEqual({
      reminded: 0,
      failed: 1,
    });
    expect(mocks.critical).toHaveBeenCalledExactlyOnceWith(
      'Support mail reminder failed',
      new Error('Could not file an unanswered support message'),
      { feedbackItemId: received?.id }
    );
    await expect(remindUnansweredSupportMail(due)).resolves.toEqual({
      reminded: 1,
      failed: 0,
    });
  });
});

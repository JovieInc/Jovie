import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  submit: vi.fn(),
  refill: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('./summer-cards.server', () => ({ submitSummerCard: hoisted.submit }));
vi.mock('@/lib/approvals/queue.server', () => ({
  approvalQueue: { refill: hoisted.refill },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: hoisted.captureError }));

const { fileSummerCard } = await import('./summer-card-filing.server');
const { summerCardInputSchema } = await import('./summer-cards');

const NOW = new Date('2026-12-18T10:00:00.000Z');
const input = summerCardInputSchema.parse({
  idempotencyKey: 'decision-2026-12-18',
  kind: 'decision',
  product: 'company',
  title: 'Keep the weekly digest',
  body: 'The weekly digest goes out on Mondays.',
  recommendation: 'Keep it',
});
const card = { id: 'sc_1', status: 'pending' };

describe('fileSummerCard', () => {
  beforeEach(() => vi.resetAllMocks());

  it('opens a newly filed card in the founder inbox', async () => {
    hoisted.submit.mockResolvedValue({ outcome: 'created', card });
    hoisted.refill.mockResolvedValue({ ran: true });
    await expect(fileSummerCard(input, NOW)).resolves.toEqual({
      outcome: 'created',
      card,
    });
    expect(hoisted.submit).toHaveBeenCalledWith(input, NOW);
    expect(hoisted.refill).toHaveBeenCalledWith(
      { workspace: 'ov', recipientUserId: 'ov:founder' },
      { force: true }
    );
  });

  it('keeps the filed card when the inbox push fails', async () => {
    hoisted.submit.mockResolvedValue({ outcome: 'created', card });
    hoisted.refill.mockRejectedValue(new Error('queue down'));
    await expect(fileSummerCard(input, NOW)).resolves.toMatchObject({
      outcome: 'created',
    });
    expect(hoisted.captureError).toHaveBeenCalledWith(
      'Summer card inbox sync failed',
      expect.any(Error),
      { cardId: 'sc_1' }
    );
  });

  it.each([{ outcome: 'replayed', card }, { outcome: 'conflict' }])(
    'pushes nothing for a $outcome',
    async submission => {
      hoisted.submit.mockResolvedValue(submission);
      await expect(fileSummerCard(input, NOW)).resolves.toEqual(submission);
      expect(hoisted.refill).not.toHaveBeenCalled();
    }
  );
});

describe('Summer card producers', () => {
  const PRODUCERS = [
    'app/api/internal/ovie/summer-cards/route.ts',
    'lib/claim/claim-verification-review.server.ts',
    'lib/customer-voice/reply.server.ts',
    'lib/founder-welcome/server.ts',
    'lib/ovie/design-candidates.server.ts',
    'lib/recovery/server.ts',
  ];

  it.each(PRODUCERS)('%s files through the inbox push', path => {
    const source = readFileSync(join(process.cwd(), path), 'utf8');
    expect(source).toContain('fileSummerCard(');
    expect(source).not.toMatch(/\bsubmitSummerCard\b/u);
  });
});

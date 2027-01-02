import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Outcome: a tip charges exactly the dollars asked for, in cents, with no
 * lost cent (JOV-18233). Drives the real POST /api/create-tip-intent handler
 * and reads the amount Stripe is asked to charge.
 *
 * The request schema accepts whole dollars only, so the route's own
 * dollars-to-cents conversion is the fail-closed layer if that schema ever
 * widens. The "schema drift" cases widen only the schema and keep the real
 * conversion, so a floor() or truncation regression there is caught.
 */

const { createIntent, widenSchema } = vi.hoisted(() => ({
  createIntent: vi.fn(),
  widenSchema: { on: false },
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: vi.fn().mockResolvedValue({ userId: 'tipper-1' }),
}));
vi.mock('@/lib/rate-limit', () => ({
  paymentIntentLimiter: { limit: vi.fn().mockResolvedValue({ success: true }) },
  createRateLimitHeaders: vi.fn().mockReturnValue({}),
  rateLimitDenialStatus: () => 429,
  rateLimitDenialMessage: (_: unknown, exhausted: string) => exhausted,
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([{ id: 'profile-1', isPublic: true }]),
        }),
      }),
    }),
  },
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { paymentIntents: { create: createIntent } },
}));
vi.mock('@/lib/validation/schemas', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/validation/schemas')>();
  const { z } = await import('zod');
  const drifted = z.object({ amount: z.number(), handle: z.string() });
  return {
    ...actual,
    tipIntentSchema: {
      safeParse: (input: unknown) =>
        widenSchema.on
          ? drifted.safeParse(input)
          : actual.tipIntentSchema.safeParse(input),
    },
  };
});

import { POST } from '@/app/api/create-tip-intent/route';

async function tip(amount: number): Promise<number | null> {
  createIntent.mockClear();
  const response = await POST(
    new NextRequest('http://localhost/api/create-tip-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, handle: 'validartist' }),
    })
  );
  if (response.status !== 200) return null;
  expect(createIntent).toHaveBeenCalledTimes(1);
  const [params] = createIntent.mock.calls[0] as [
    { amount: number; metadata: { amount_cents: string } },
  ];
  expect(params.metadata.amount_cents).toBe(String(params.amount));
  return params.amount;
}

beforeEach(() => {
  widenSchema.on = false;
  createIntent.mockResolvedValue({ client_secret: 'pi_secret' });
});

describe('tip dollars become the exact cents charged', () => {
  it('charges n * 100 cents for every whole-dollar tip from $1 to $500', async () => {
    for (let dollars = 1; dollars <= 500; dollars++) {
      expect(await tip(dollars)).toBe(dollars * 100);
    }
  });

  it('never charges a fractional tip under the live schema: $19.99 is refused, not rounded', async () => {
    expect(await tip(19.99)).toBeNull();
    expect(createIntent).not.toHaveBeenCalled();
  });

  it('keeps every cent if the schema drifts to accept cents: $19.99 charges 1999', async () => {
    widenSchema.on = true;
    const edges: Array<[number, number]> = [
      [19.99, 1999],
      [1.01, 101],
      [4.35, 435],
      [8.2, 820],
      [33.33, 3333],
      [64.99, 6499],
      [499.99, 49999],
      [1, 100],
      [500, 50000],
    ];
    for (const [dollars, cents] of edges) {
      expect(await tip(dollars)).toBe(cents);
    }
  });

  it('keeps every cent for each amount from $1.00 to $20.00 under schema drift', async () => {
    widenSchema.on = true;
    for (let cents = 100; cents <= 2000; cents++) {
      expect(await tip(cents / 100)).toBe(cents);
    }
  });

  it('still refuses out-of-range amounts under schema drift', async () => {
    widenSchema.on = true;
    for (const dollars of [0, 0.99, 500.01, -5, Number.MAX_SAFE_INTEGER]) {
      expect(await tip(dollars)).toBeNull();
    }
    expect(createIntent).not.toHaveBeenCalled();
  });
});

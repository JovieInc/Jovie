import { describe, expect, it, vi } from 'vitest';
import type { GoldenPathBillingContext } from '../../e2e/helpers/golden-path-billing';
import { completeCertifiedCheckoutControls } from '../../e2e/helpers/golden-path-checkout-controls';

const controls = vi.hoisted(() => ({
  gate: vi.fn(),
  reset: vi.fn(),
  steps: [] as string[],
}));

vi.mock('@neondatabase/serverless', () => ({ neon: vi.fn() }));
vi.mock('@playwright/test', () => ({
  expect: (value: unknown) => ({
    toBe: (expected: string) => expect(value).toBe(expected),
    toMatchObject: (expected: object) => expect(value).toMatchObject(expected),
    toHaveCount: (count: number) => expect(value).toHaveLength(count),
  }),
}));
vi.mock('../../e2e/utils/prod-cert-steps', () => ({
  recordCertCapabilities: vi.fn(),
  certStepBlocked: vi.fn(),
  async certStep(_: string, id: string, check: () => Promise<void>) {
    await check();
    controls.steps.push(id);
  },
}));
vi.mock('../../e2e/helpers/golden-path-checkout-fixture', () => ({
  prepareCertifiedCheckout: async () => ({
    origin: 'https://app.test',
    create: async (sessionId: string) => ({
      sessionId,
      url: `https://checkout.test/${sessionId}`,
      cancelUrl: 'https://app.test/cancel',
    }),
    stripeClient: {
      checkout: {
        sessions: {
          retrieve: async () => ({
            status: 'open',
            payment_status: 'unpaid',
            subscription: null,
          }),
        },
      },
    },
    resetStripe: controls.reset,
  }),
}));
vi.mock('../../e2e/helpers/golden-path-tasks-gate', () => ({
  expectFreeTasksGate: controls.gate,
}));
vi.mock('../../e2e/helpers/golden-path-money-user', () => ({
  readMoneyUser: async () => ({ isPro: false, plan: 'free' }),
}));
vi.mock('../../e2e/helpers/hosted-checkout', () => ({
  submitCardPayment: vi.fn(),
  expectHostedCardDecline: vi.fn(),
}));
vi.mock('../../e2e/helpers/original-checkout-proof', () => ({
  readOriginalCheckoutDecline: vi.fn(),
}));
vi.mock('../../e2e/helpers/stripe-helpers', () => ({
  expireRunOwnedTestCheckoutSession: vi.fn(),
  getBillingStatus: async () => ({ isPro: false, plan: 'free' }),
  TEST_CARD_DECLINE: {},
}));

describe('Checkout control receipts', () => {
  it.each([
    ['https://app.test/cancel', 'cone-checkout-cancel-truthful'],
    ['https://checkout.test/decline', 'cone-checkout-failure-truthful'],
  ])(
    'fails the corresponding step if Tasks unlocks after %s',
    async (broken, step) => {
      let current = 'https://app.test/';
      const page = {
        goto: async (url: string) => {
          current = url;
        },
        url: () => current,
        getByTestId: () => [],
      };
      const seen: string[] = [];
      controls.steps.length = 0;
      controls.reset.mockClear();
      controls.gate.mockImplementation(async () => {
        seen.push(current);
        if (current === broken) throw new Error('Tasks unlocked');
      });
      await expect(
        completeCertifiedCheckoutControls({
          page,
        } as unknown as GoldenPathBillingContext)
      ).rejects.toThrow(AggregateError);
      expect(seen).toEqual([
        'https://app.test/',
        'https://app.test/cancel',
        'https://checkout.test/decline',
      ]);
      expect(controls.steps).not.toContain(step);
      expect(controls.steps).toHaveLength(2);
      expect(controls.reset).toHaveBeenCalledOnce();
    }
  );
});

/**
 * Shared mock harness for the plan-change tests (plan-change.critical.test.ts
 * and plan-change.schedule.test.ts). Importing this module registers the
 * Stripe client, config, logger and error-tracking mocks.
 */

import { vi } from 'vitest';

// Hoisted mocks - must be defined before vi.mock calls
const {
  mockStripePrices,
  mockStripeSubscriptions,
  mockStripeInvoices,
  mockStripeSubscriptionSchedules,
  mockCaptureError,
  mockGetActivePriceIds,
  mockGetPriceMappingDetails,
  mockPriceMappings,
} = vi.hoisted(() => ({
  mockStripePrices: { retrieve: vi.fn() },
  mockStripeSubscriptions: {
    list: vi.fn(),
    retrieve: vi.fn(),
    update: vi.fn(),
  },
  mockStripeInvoices: {
    createPreview: vi.fn(),
  },
  mockStripeSubscriptionSchedules: {
    list: vi.fn(),
    cancel: vi.fn(),
    release: vi.fn(),
    create: vi.fn(),
    retrieve: vi.fn(),
    update: vi.fn(),
  },
  mockCaptureError: vi.fn(),
  mockGetActivePriceIds: vi.fn(),
  mockGetPriceMappingDetails: vi.fn(),
  mockPriceMappings: {} as Record<string, unknown>,
}));

vi.mock('server-only', () => ({}));

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    prices: mockStripePrices,
    subscriptions: mockStripeSubscriptions,
    invoices: mockStripeInvoices,
    subscriptionSchedules: mockStripeSubscriptionSchedules,
  },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// Mock config with controllable values
vi.mock('@/lib/stripe/config', () => ({
  getActivePriceIds: mockGetActivePriceIds,
  getPriceMappingDetails: mockGetPriceMappingDetails,
  get ACTIVE_PRICE_MAPPINGS() {
    return mockPriceMappings;
  },
}));

// --- Test data factories ---

const PRICE_PRO_MONTHLY = 'price_pro_monthly';
const PRICE_PRO_YEARLY = 'price_pro_yearly';
const PRICE_MAX_MONTHLY = 'price_max_monthly';
const PRICE_MAX_YEARLY = 'price_max_yearly';

const priceMappingsData: Record<
  string,
  {
    priceId: string;
    plan: 'free' | 'pro' | 'max';
    amount: number;
    currency: string;
    interval: 'month' | 'year';
    description: string;
  }
> = {
  [PRICE_PRO_MONTHLY]: {
    priceId: PRICE_PRO_MONTHLY,
    plan: 'pro',
    amount: 2000,
    currency: 'usd',
    interval: 'month',
    description: 'Pro Monthly',
  },
  [PRICE_PRO_YEARLY]: {
    priceId: PRICE_PRO_YEARLY,
    plan: 'pro',
    amount: 19200,
    currency: 'usd',
    interval: 'year',
    description: 'Pro Yearly',
  },
  [PRICE_MAX_MONTHLY]: {
    priceId: PRICE_MAX_MONTHLY,
    plan: 'max',
    amount: 20000,
    currency: 'usd',
    interval: 'month',
    description: 'Max Monthly',
  },
  [PRICE_MAX_YEARLY]: {
    priceId: PRICE_MAX_YEARLY,
    plan: 'max',
    amount: 192000,
    currency: 'usd',
    interval: 'year',
    description: 'Max Yearly',
  },
};

/** Raw subscription fields; test files cast the result to Stripe.Subscription. */
function makeSubscriptionFields(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sub_123',
    status: 'active',
    current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
    current_period_start: Math.floor(Date.now() / 1000) - 86400,
    metadata: {},
    items: {
      data: [
        {
          id: 'si_item_1',
          price: { id: PRICE_PRO_MONTHLY },
        },
      ],
    },
    ...overrides,
  };
}

/** Reset mocks and the price catalogue; call from beforeEach. */
export function resetPlanChangeMocks() {
  vi.clearAllMocks();
  mockStripePrices.retrieve.mockImplementation(async (id: string) => ({
    id,
    active: true,
    currency: priceMappingsData[id].currency,
    unit_amount: priceMappingsData[id].amount,
    type: 'recurring',
    billing_scheme: 'per_unit',
    transform_quantity: null,
    recurring: {
      interval: priceMappingsData[id].interval,
      interval_count: 1,
      usage_type: 'licensed',
    },
  }));

  // Default config mocks
  mockGetActivePriceIds.mockReturnValue([
    PRICE_PRO_MONTHLY,
    PRICE_PRO_YEARLY,
    PRICE_MAX_MONTHLY,
    PRICE_MAX_YEARLY,
  ]);
  mockGetPriceMappingDetails.mockImplementation(
    (priceId: string) => priceMappingsData[priceId] || null
  );

  // Populate ACTIVE_PRICE_MAPPINGS object
  Object.keys(mockPriceMappings).forEach(
    k => delete (mockPriceMappings as Record<string, unknown>)[k]
  );
  Object.assign(mockPriceMappings, priceMappingsData);
}

export {
  makeSubscriptionFields,
  mockCaptureError,
  mockGetActivePriceIds,
  mockGetPriceMappingDetails,
  mockStripeInvoices,
  mockStripePrices,
  mockStripeSubscriptionSchedules,
  mockStripeSubscriptions,
  PRICE_MAX_MONTHLY,
  PRICE_MAX_YEARLY,
  PRICE_PRO_MONTHLY,
  PRICE_PRO_YEARLY,
  priceMappingsData,
};

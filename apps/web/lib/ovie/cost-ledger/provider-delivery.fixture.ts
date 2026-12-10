export const providerDeliveryReadAt = '2026-07-05T12:00:00Z';
const freshness = {
  readAt: '2026-07-03T12:00:00Z',
  freshUntil: '2026-07-06T12:00:00Z',
};
const window = { start: '2026-06-01T00:00:00Z', end: '2026-07-01T00:00:00Z' };
const identity = {
  provider: 'neon',
  account: 'jovie',
  invoice: 'fixture-invoice',
  revision: 2,
};
const billed = { cents: 1200, currency: 'USD' };
const paid = { ...identity, kind: 'paid-receipt', amount: billed };

export const providerDeliveryFixture = {
  schema: 'jovie.provider-delivery/v1',
  source: {
    ...identity,
    kind: 'finalized-vendor-invoice',
    freshness,
    window,
    environment: 'production',
    billed,
    appliedCreditCents: 300,
    completeProductionCost: true,
  },
  receipts: [
    { ...paid, kind: 'payment-failed' },
    { ...paid, revision: 1, amount: { ...billed, cents: 1100 } },
    paid,
    paid,
  ],
  activity: {
    window,
    freshness,
    environment: 'production',
    eligibleActiveWorkspaces: 4,
    successfulAgentOutcomes: 3,
  },
};

export const settlementFixture = {
  kind: 'independent-cash-ledger',
  freshness,
  transactions: [
    {
      ...identity,
      transaction: 'fixture-payment',
      kind: 'payment',
      amount: billed,
    },
  ],
};

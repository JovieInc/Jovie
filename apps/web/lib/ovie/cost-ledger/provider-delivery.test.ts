import { describe, expect, it } from 'vitest';
import { reconcileProviderDelivery } from './provider-delivery';
import {
  providerDeliveryFixture as fixture,
  providerDeliveryReadAt,
  settlementFixture,
} from './provider-delivery.fixture';

const now = new Date(providerDeliveryReadAt);
const payment = settlementFixture.transactions[0];

describe('provider delivery evidence', () => {
  it('counts one finalized invoice across receipt copies, a failed attempt and an older revision, without inferring cash', () => {
    expect(reconcileProviderDelivery(fixture, now)).toMatchObject({
      invoiceState: 'source-confirmed',
      billedCents: 1200,
      appliedCreditCents: 300,
      cashPaidCents: null,
      centsPerWorkspace: 300,
      centsPerOutcome: 400,
    });
  });

  it.each(['currency', 'amount'])(
    'withholds disputed invoice values on mismatched %s',
    mismatch => {
      const receipt = {
        ...fixture.receipts[2],
        amount:
          mismatch === 'currency'
            ? { cents: 1200, currency: 'EUR' }
            : { cents: 1201, currency: 'USD' },
      };
      expect(
        reconcileProviderDelivery({ ...fixture, receipts: [receipt] }, now)
      ).toMatchObject({
        invoiceState: 'conflict',
        billedCents: null,
        centsPerWorkspace: null,
      });
    }
  );

  it('cannot use receipts without a finalized provider source', () => {
    expect(
      reconcileProviderDelivery({ ...fixture, source: null }, now)
    ).toBeNull();
  });

  it('withholds a source invoice when a paid receipt proves a newer revision exists', () => {
    expect(
      reconcileProviderDelivery(
        {
          ...fixture,
          receipts: [{ ...fixture.receipts[2], revision: 3 }],
        },
        now
      )
    ).toMatchObject({ invoiceState: 'conflict', billedCents: null });
  });

  it('deduplicates the same independently settled transaction', () => {
    expect(
      reconcileProviderDelivery(
        {
          ...fixture,
          settlement: {
            ...settlementFixture,
            transactions: [payment, payment],
          },
        },
        now
      )?.cashPaidCents
    ).toBe(1200);
  });

  it.each(
    [
      [{ ...payment, provider: 'vercel' }],
      [{ ...payment, account: 'other' }],
      [{ ...payment, invoice: 'other' }],
      [{ ...payment, revision: 1 }],
      [{ ...payment, amount: { cents: 1200, currency: 'EUR' } }],
      [payment, { ...payment, transaction: 'another-payment' }],
      [
        payment,
        {
          ...payment,
          transaction: 'fixture-refund',
          revision: 1,
          kind: 'refund',
        },
      ],
    ].map(transactions => ({ transactions }))
  )('withholds unmatched or ambiguous settlement: %j', ({ transactions }) => {
    expect(
      reconcileProviderDelivery(
        {
          ...fixture,
          settlement: { ...settlementFixture, transactions },
        },
        now
      )
    ).toMatchObject({ billedCents: 1200, cashPaidCents: null });
  });

  it('withholds stale invoice and cash even when the receipt still matches', () => {
    expect(
      reconcileProviderDelivery(
        { ...fixture, settlement: settlementFixture },
        new Date('2026-07-07T00:00:00Z')
      )
    ).toMatchObject({
      invoiceState: 'stale',
      billedCents: null,
      cashPaidCents: null,
      centsPerOutcome: null,
    });
  });

  it('withholds mixed-environment and incomplete production ratios without hiding the invoice', () => {
    for (const scope of [
      { environment: 'mixed' },
      { completeProductionCost: false },
    ]) {
      expect(
        reconcileProviderDelivery(
          { ...fixture, source: { ...fixture.source, ...scope } },
          now
        )
      ).toMatchObject({
        billedCents: 1200,
        centsPerWorkspace: null,
        centsPerOutcome: null,
      });
    }
  });

  it('withholds ratios when the activity window differs or coverage is missing', () => {
    const mismatched = {
      ...fixture.activity,
      window: { ...fixture.activity.window, start: '2026-06-02T00:00:00Z' },
    };
    for (const activity of [mismatched, undefined]) {
      expect(
        reconcileProviderDelivery({ ...fixture, activity }, now)
      ).toMatchObject({
        eligibleActiveWorkspaces: null,
        successfulAgentOutcomes: null,
        centsPerWorkspace: null,
        centsPerOutcome: null,
      });
    }
  });

  it('keeps a known zero denominator distinct from unknown but never divides by it', () => {
    expect(
      reconcileProviderDelivery(
        {
          ...fixture,
          activity: {
            ...fixture.activity,
            eligibleActiveWorkspaces: 0,
            successfulAgentOutcomes: null,
          },
        },
        now
      )
    ).toMatchObject({
      eligibleActiveWorkspaces: 0,
      successfulAgentOutcomes: null,
      centsPerWorkspace: null,
      centsPerOutcome: null,
    });
  });
});

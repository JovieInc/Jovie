import { describe, expect, it } from 'vitest';

import {
  type CostLedgerInvoiceObservation,
  type CostLedgerInvoicePayment,
  reconcileInvoice,
} from './index';

const scope = {
  provider: 'neon',
  accountId: 'account-a',
  invoiceId: 'invoice-a',
};
const amount = { cents: 1_000, currency: 'USD' };
const now = new Date('2026-12-05T00:00:00Z');
const receipt: CostLedgerInvoiceObservation = {
  ...scope,
  kind: 'paid-receipt',
  amount,
  evidence: {
    source: 'billing-email',
    authority: 'observation',
    ref: 'receipt-a',
    observedAt: '2026-12-04T00:00:00Z',
    freshUntil: '2026-12-06T00:00:00Z',
  },
};
const payment: CostLedgerInvoicePayment = {
  ...scope,
  amount,
  state: 'settled',
  transactionId: 'transaction-a',
  evidence: {
    ...receipt.evidence,
    ref: 'transaction-a',
    source: 'ledger-settlement',
    authority: 'authoritative',
  },
};

describe('reconcileInvoice', () => {
  it('counts receipt copies and a prior failed notice as one invoice with unknown cash settlement', () => {
    const observations: CostLedgerInvoiceObservation[] = [
      { ...receipt, kind: 'payment-failed' },
      receipt,
      { ...receipt, evidence: { ...receipt.evidence, ref: 'receipt-copy' } },
    ];
    expect(reconcileInvoice(scope, observations, [], now)).toEqual({
      state: 'observed',
      invoiced: amount,
      settled: null,
    });
  });

  it('keeps settlement unknown without a fresh authoritative ledger match for the exact invoice', () => {
    const candidates: CostLedgerInvoicePayment[] = [
      { ...payment, accountId: 'account-b' },
      { ...payment, provider: 'another-provider' },
      { ...payment, invoiceId: 'invoice-b' },
      { ...payment, evidence: receipt.evidence },
      {
        ...payment,
        evidence: {
          ...payment.evidence,
          freshUntil: payment.evidence.observedAt,
        },
      },
      { ...payment, state: 'failed' },
    ];
    expect(
      reconcileInvoice(scope, [receipt], candidates, now).settled
    ).toBeNull();
    expect(
      reconcileInvoice(
        scope,
        [{ ...receipt, kind: 'payment-failed' }],
        [payment],
        now
      ).state
    ).toBe('unmatched');
  });

  it('accepts duplicate copies of the same matching ledger transaction', () => {
    expect(reconcileInvoice(scope, [receipt], [payment, payment], now)).toEqual(
      {
        state: 'reconciled',
        invoiced: amount,
        settled: amount,
      }
    );
  });

  it('withholds settlement for currency conflicts, multiple charges and refunds', () => {
    const conflicts: CostLedgerInvoicePayment[][] = [
      [{ ...payment, amount: { ...amount, currency: 'EUR' } }],
      [payment, { ...payment, transactionId: 'transaction-b' }],
      [
        payment,
        { ...payment, transactionId: 'transaction-b', state: 'refunded' },
      ],
    ];
    for (const payments of conflicts) {
      expect(reconcileInvoice(scope, [receipt], payments, now)).toEqual({
        state: 'conflict',
        invoiced: amount,
        settled: null,
      });
    }
  });

  it('withholds the amount when a current reissue disagrees or the receipt is stale', () => {
    const reissue = { ...receipt, amount: { ...amount, cents: 2_000 } };
    expect(reconcileInvoice(scope, [receipt, reissue], [], now)).toEqual({
      state: 'conflict',
      invoiced: null,
      settled: null,
    });
    expect(
      reconcileInvoice(scope, [receipt], [], new Date('2026-12-07T00:00:00Z'))
    ).toEqual({
      state: 'stale',
      invoiced: null,
      settled: null,
    });
  });
});

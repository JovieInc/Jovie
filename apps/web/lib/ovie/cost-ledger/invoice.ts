import type { CostLedgerAmount, CostLedgerEvidenceRef } from './contract';

export interface CostLedgerInvoiceScope {
  readonly provider: string;
  readonly accountId: string;
  readonly invoiceId: string;
}

export interface CostLedgerInvoiceObservation extends CostLedgerInvoiceScope {
  readonly kind: 'invoice' | 'paid-receipt' | 'payment-failed';
  readonly amount: CostLedgerAmount;
  readonly evidence: CostLedgerEvidenceRef;
}

export interface CostLedgerInvoicePayment extends CostLedgerInvoiceScope {
  readonly transactionId: string;
  readonly state: 'settled' | 'failed' | 'refunded';
  readonly amount: CostLedgerAmount;
  readonly evidence: CostLedgerEvidenceRef;
}

export interface CostLedgerInvoiceReconciliation {
  readonly state:
    | 'unmatched'
    | 'stale'
    | 'conflict'
    | 'observed'
    | 'reconciled';
  readonly invoiced: CostLedgerAmount | null;
  readonly settled: CostLedgerAmount | null;
}

function matchesInvoice(
  observation: CostLedgerInvoiceScope,
  scope: CostLedgerInvoiceScope
): boolean {
  return (
    observation.provider === scope.provider &&
    observation.accountId === scope.accountId &&
    observation.invoiceId === scope.invoiceId
  );
}

function isFresh(evidence: CostLedgerEvidenceRef, now: Date): boolean {
  const observedAt = Date.parse(evidence.observedAt);
  return (
    observedAt <= now.getTime() &&
    evidence.freshUntil !== undefined &&
    Date.parse(evidence.freshUntil) >= now.getTime()
  );
}

function agrees(a: CostLedgerAmount, b: CostLedgerAmount): boolean {
  return (
    Number.isSafeInteger(b.cents) &&
    b.cents >= 0 &&
    /^[A-Z]{3}$/.test(b.currency) &&
    a.cents === b.cents &&
    a.currency === b.currency
  );
}

/** Match one invoice from sanitized evidence, with at most one full settlement. */
export function reconcileInvoice(
  scope: CostLedgerInvoiceScope,
  observations: readonly CostLedgerInvoiceObservation[],
  payments: readonly CostLedgerInvoicePayment[],
  now: Date
): CostLedgerInvoiceReconciliation {
  const unknown = { invoiced: null, settled: null };
  const invoiceEvidence = observations.filter(
    row => matchesInvoice(row, scope) && row.kind !== 'payment-failed'
  );
  if (invoiceEvidence.length === 0) return { state: 'unmatched', ...unknown };

  const freshInvoices = invoiceEvidence.filter(row =>
    isFresh(row.evidence, now)
  );
  const invoiced = freshInvoices[0]?.amount;
  if (!invoiced) return { state: 'stale', ...unknown };
  if (freshInvoices.some(row => !agrees(invoiced, row.amount))) {
    return { state: 'conflict', ...unknown };
  }

  const ledgerEvidence = payments.filter(
    row =>
      matchesInvoice(row, scope) &&
      row.evidence.source === 'ledger-settlement' &&
      row.evidence.authority === 'authoritative' &&
      isFresh(row.evidence, now)
  );
  const settled = ledgerEvidence.filter(row => row.state === 'settled');
  if (settled.length === 0) {
    return { state: 'observed', invoiced, settled: null };
  }

  // Multiple distinct settlements and refunds need transaction allocation.
  const transactionIds = new Set(settled.map(row => row.transactionId));
  if (
    transactionIds.size !== 1 ||
    settled.some(row => !row.transactionId || !agrees(invoiced, row.amount)) ||
    ledgerEvidence.some(row => row.state === 'refunded')
  ) {
    return { state: 'conflict', invoiced, settled: null };
  }
  return { state: 'reconciled', invoiced, settled: invoiced };
}

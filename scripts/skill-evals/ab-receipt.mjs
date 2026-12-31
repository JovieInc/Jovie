import { AB_RECEIPT_SCHEMA, digestText } from './ab-blind.mjs';

export const RECEIPT_MARKER = AB_RECEIPT_SCHEMA;

const MARKER_RE = new RegExp(
  `^<!-- ${RECEIPT_MARKER.replace(/\//g, '\\/')}\\s+(\\{[\\s\\S]*?\\})\\s*-->[ \\t]*$`,
  'gm'
);

export function parseAbReceipts(body) {
  const rows = [];
  for (const [, json] of (body ?? '').matchAll(MARKER_RE)) {
    try {
      rows.push(JSON.parse(json));
    } catch {
      // malformed markers carry no evidence
    }
  }
  return rows;
}

export function formatAbReceiptMarker(receipt) {
  const payload = {
    head: receipt.head,
    scope: receipt.scope,
    textA: receipt.textA,
    textB: receipt.textB,
    verdict: receipt.verdict,
    scoreA: receipt.summary?.scoreA,
    scoreB: receipt.summary?.scoreB,
    lift: receipt.summary?.lift,
    status: receipt.status,
  };
  return `<!-- ${RECEIPT_MARKER} ${JSON.stringify(payload)} -->`;
}

const SHIP_VERDICTS = new Set(['ship-candidate']);

/**
 * @param {object} receipt
 * @param {{ head?: string, textA?: string, textB?: string, scope?: string }} ctx
 */
export function validateAbReceipt(receipt, { head, textA, textB, scope }) {
  if (receipt?.schema && receipt.schema !== AB_RECEIPT_SCHEMA) {
    return { ok: false, reason: 'wrong receipt schema' };
  }
  if (head && receipt.head && receipt.head !== head) {
    return { ok: false, reason: 'head mismatch' };
  }
  if (textA && receipt.textA && receipt.textA !== digestText(textA)) {
    return { ok: false, reason: 'text A digest mismatch' };
  }
  if (textB && receipt.textB && receipt.textB !== digestText(textB)) {
    return { ok: false, reason: 'text B digest mismatch' };
  }
  if (scope && receipt.scope && receipt.scope !== scope) {
    return { ok: false, reason: 'scope mismatch' };
  }
  if (receipt.status === 'capacity-skipped') {
    return { ok: true, mode: 'capacity-skipped' };
  }
  if (receipt.status !== 'executed') {
    return { ok: false, reason: `status ${receipt.status}` };
  }
  if (receipt.regressions?.length > 0) {
    return { ok: false, reason: 'deliberate-red or invariant regression' };
  }
  if (!SHIP_VERDICTS.has(receipt.verdict)) {
    return { ok: false, reason: `verdict ${receipt.verdict}` };
  }
  return { ok: true, mode: receipt.verdict };
}

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AB_RECEIPT_SCHEMA,
  digestAbResults,
  digestText,
  fixedTasksDigest,
} from './ab-blind.mjs';
import { scopedChangesArePureRemoval } from './ab-scope.mjs';

export const RECEIPT_MARKER = AB_RECEIPT_SCHEMA;

const MARKER_RE = new RegExp(
  `^<!-- ${RECEIPT_MARKER.replace(/\//g, '\\/')}\\s+(\\{[\\s\\S]*?\\})\\s*-->[ \\t]*$`,
  'gm'
);

export const CI_EMULATED_AB_PROOF = 'workers-ai-ci-emulated';
export const TRUSTED_AB_PROOFS = new Set([
  'workers-ai-included',
  CI_EMULATED_AB_PROOF,
]);

const MOCK_PROOF_MARKERS = new Set(['hermetic-mock', 'demonstration', 'mock']);

const SHIP_VERDICTS = new Set(['ship-candidate']);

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
    model: receipt.model,
    tasksHash: receipt.tasksHash,
    proof: receipt.proof,
    ciRunId: receipt.ciRunId ?? receipt.producerRunId,
    producerRunId: receipt.producerRunId ?? receipt.ciRunId,
  };
  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) delete payload[key];
  }
  return `<!-- ${RECEIPT_MARKER} ${JSON.stringify(payload)} -->`;
}

/**
 * Revert/delete-only scoped edits do not require an A/B receipt.
 * @param {string[]} scoped
 * @param {Record<string, { base: string, head: string }>} textByFile
 * @param {{ base?: string, head?: string }} git
 */
export function isScopedRevertOnly(scoped, textByFile, git = {}) {
  if (scoped.length === 0) return false;
  const { base, head } = git;
  const sha = /^[0-9a-f]{40}$/;
  if (base && head && sha.test(base) && sha.test(head)) {
    try {
      if (scopedChangesArePureRemoval(base, head, scoped)) return true;
    } catch {
      // fall through to per-file heuristics
    }
  }
  return scoped.every(path => {
    const pair = textByFile?.[path];
    if (!pair) return false;
    return pair.head.trim() === '' && pair.base.trim() !== '';
  });
}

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

/**
 * Merge-queue enforcement: receipts must be CI-backed or admissible live proof.
 * @param {object} receipt
 * @param {{ head?: string, textA?: string, textB?: string, scope?: string, tasksHash?: string, ciRunId?: string, requireProducerRunId?: string, requireCiBacking?: boolean }} ctx
 */
export function validateTrustedAbReceipt(receipt, ctx) {
  const base = validateAbReceipt(receipt, ctx);
  if (!base.ok) return base;

  if (ctx.requireCiBacking && !receipt.ci) {
    return { ok: false, reason: 'not ci-backed' };
  }
  if (receipt.status === 'executed') {
    if (!Array.isArray(receipt.results) || receipt.results.length === 0) {
      return { ok: false, reason: 'missing results payload' };
    }
    if (!receipt.resultsDigest) {
      return { ok: false, reason: 'missing resultsDigest' };
    }
    if (receipt.resultsDigest !== digestAbResults(receipt.results)) {
      return { ok: false, reason: 'resultsDigest mismatch' };
    }
  }

  if (receipt.status === 'capacity-skipped') {
    return { ok: false, reason: 'capacity-skipped' };
  }
  if (receipt.verdict === 'zero-lift') {
    return { ok: false, reason: 'zero-lift' };
  }
  if (!receipt.proof || !TRUSTED_AB_PROOFS.has(receipt.proof)) {
    const proof = receipt.proof ?? 'missing';
    if (MOCK_PROOF_MARKERS.has(proof)) {
      return { ok: false, reason: `mock proof ${proof}` };
    }
    return { ok: false, reason: `unknown proof ${proof}` };
  }
  if (receipt.proof === CI_EMULATED_AB_PROOF) {
    if (!receipt.ci) {
      return { ok: false, reason: 'emulated proof requires ci' };
    }
    if (receipt.relayEmulator !== 'ab-ci-relay/v1') {
      return { ok: false, reason: 'relayEmulator mismatch' };
    }
  }
  const model = String(receipt.model ?? '');
  if (model.startsWith('mock/') || model === 'mock') {
    return { ok: false, reason: `mock model ${model}` };
  }
  const expectedTasks = ctx.tasksHash ?? fixedTasksDigest();
  if (!receipt.tasksHash || receipt.tasksHash !== expectedTasks) {
    return { ok: false, reason: 'tasksHash mismatch' };
  }
  const producerRequired = ctx.requireProducerRunId ?? ctx.ciRunId;
  if (producerRequired) {
    const got = String(receipt.producerRunId ?? receipt.ciRunId ?? '');
    if (!got || got !== String(producerRequired)) {
      return { ok: false, reason: 'producerRunId mismatch' };
    }
  }
  return { ok: true, mode: receipt.verdict };
}

export function loadCiManifest(dir) {
  try {
    return JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function loadCiReceipts(dir) {
  const byScope = new Map();
  let entries;
  try {
    entries = readdirSync(dir).filter(
      name => name.endsWith('.json') && name !== 'manifest.json'
    );
  } catch {
    return byScope;
  }
  for (const name of entries) {
    try {
      const receipt = JSON.parse(readFileSync(resolve(dir, name), 'utf8'));
      if (receipt.scope) byScope.set(receipt.scope, receipt);
    } catch {
      // ignore corrupt artifacts
    }
  }
  return byScope;
}

export function receiptDigestsMatch(a, b) {
  if (!a || !b) return false;
  const keys = [
    'head',
    'scope',
    'textA',
    'textB',
    'verdict',
    'status',
    'tasksHash',
    'proof',
  ];
  return keys.every(key => (a[key] ?? null) === (b[key] ?? null));
}

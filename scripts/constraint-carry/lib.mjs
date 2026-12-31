// Mechanical carry-through for ticket constraints and approvals across compaction.
// Receipts live under .cache so they survive a compacted prompt without a new store.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SCHEMA = 'jovie-constraint-receipt/v1';
export const RECEIPT_DIR = '.cache/constraint-carry';
export const MAX_LINES = 40;

const CONSTRAINT =
  /\b(?:do not|don't|never|must not|must|only|cannot|can't)\b/i;
const APPROVAL = /\b(?:approv(?:e|ed|al)|park(?:ed)?|do not merge)\b/i;

/** @param {string} line */
export function normalizeLine(line) {
  return String(line)
    .replace(/^\s*[-*]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @param {string} text
 * @returns {{ constraints: string[], approvals: string[] }}
 */
export function extractLines(text) {
  const constraints = [];
  const approvals = [];
  const seen = new Set();
  for (const raw of String(text ?? '').split('\n')) {
    const line = normalizeLine(raw);
    if (line.length < 8 || line.length > 400) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    const isApproval = APPROVAL.test(line);
    const isConstraint = CONSTRAINT.test(line);
    if (!isApproval && !isConstraint) continue;
    seen.add(key);
    if (isApproval) approvals.push(line);
    if (isConstraint) constraints.push(line);
    if (constraints.length + approvals.length >= MAX_LINES) break;
  }
  return { constraints, approvals };
}

/** @param {{ constraints: string[], approvals: string[] }} lines */
export function receiptHash(lines) {
  const payload = [...lines.constraints, ...lines.approvals]
    .map(line => line.toLowerCase())
    .sort()
    .join('\n');
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * @param {{ issue?: string, text?: string }} input
 */
export function buildReceipt({ issue = '', text = '' } = {}) {
  const lines = extractLines(text);
  const hash = receiptHash(lines);
  return {
    schema: SCHEMA,
    issue: issue || null,
    hash,
    constraints: lines.constraints,
    approvals: lines.approvals,
  };
}

/** @param {ReturnType<typeof buildReceipt>} receipt */
export function renderReceipt(receipt) {
  const lines = [
    `# Constraint receipt ${receipt.issue ?? ''}`.trim(),
    '',
    `Constraint-receipt: ${receipt.hash}`,
    '',
    'Carry every line below through compaction, handoff, and the PR body.',
    '',
    '## Constraints',
  ];
  if (receipt.constraints.length === 0) lines.push('(none extracted)');
  for (const line of receipt.constraints) lines.push(`- ${line}`);
  lines.push('', '## Approvals');
  if (receipt.approvals.length === 0) lines.push('(none extracted)');
  for (const line of receipt.approvals) lines.push(`- ${line}`);
  return `${lines.join('\n')}\n`;
}

/**
 * @param {ReturnType<typeof buildReceipt>} receipt
 * @param {string} candidate
 */
export function missingFrom(receipt, candidate) {
  const haystack = normalizeLine(candidate).toLowerCase();
  const missing = [];
  if (!haystack.includes(receipt.hash.toLowerCase())) {
    missing.push(`Constraint-receipt: ${receipt.hash}`);
  }
  for (const line of [...receipt.constraints, ...receipt.approvals]) {
    if (!haystack.includes(line.toLowerCase())) missing.push(line);
  }
  return missing;
}

/** @param {string} root @param {string} issue */
export function receiptPath(root, issue) {
  const safe = String(issue || 'unknown').replace(/[^A-Za-z0-9._-]+/g, '_');
  return join(root, RECEIPT_DIR, `${safe}.json`);
}

/**
 * @param {string} root
 * @param {ReturnType<typeof buildReceipt>} receipt
 */
export function writeReceipt(root, receipt) {
  const path = receiptPath(root, receipt.issue ?? 'unknown');
  mkdirSync(join(root, RECEIPT_DIR), { recursive: true });
  writeFileSync(path, `${JSON.stringify(receipt, null, 2)}\n`);
  return path;
}

/** @param {string} root @param {string} issue */
export function readReceipt(root, issue) {
  return JSON.parse(readFileSync(receiptPath(root, issue), 'utf8'));
}

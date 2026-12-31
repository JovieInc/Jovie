import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { carry } from './carry.mjs';
import { checkCarry } from './check.mjs';
import {
  buildReceipt,
  extractLines,
  missingFrom,
  renderReceipt,
} from './lib.mjs';

const ticket = `
Constraints
Do not merge. Do not push to main.
Do not change the live ruleset, credentials, app permissions, or spend.
Tim approved the warn-only check.
`;

test('extracts constraints and approvals from ticket text', () => {
  const lines = extractLines(ticket);
  assert.ok(lines.constraints.some(line => /do not merge/i.test(line)));
  assert.ok(lines.approvals.some(line => /approved/i.test(line)));
});

test('receipt hash is stable and the rendered block carries every line', () => {
  const receipt = buildReceipt({ issue: 'JOV-18517', text: ticket });
  const again = buildReceipt({ issue: 'JOV-18517', text: ticket });
  assert.equal(receipt.hash, again.hash);
  const markdown = renderReceipt(receipt);
  assert.deepEqual(missingFrom(receipt, markdown), []);
});

test('compacted summary that drops a constraint fails the check', () => {
  const root = mkdtempSync(join(tmpdir(), 'constraint-carry-'));
  const written = carry({ root, issue: 'JOV-18517', text: ticket });
  const kept = checkCarry({
    root,
    issue: 'JOV-18517',
    text: written.markdown,
  });
  assert.equal(kept.ok, true);
  const dropped = checkCarry({
    root,
    issue: 'JOV-18517',
    text: 'Implemented the feature and opened a PR.',
  });
  assert.equal(dropped.ok, false);
  assert.ok(dropped.missing.length > 0);
  const stored = JSON.parse(
    readFileSync(join(root, '.cache/constraint-carry/JOV-18517.json'), 'utf8')
  );
  assert.equal(stored.hash, written.receipt.hash);
});

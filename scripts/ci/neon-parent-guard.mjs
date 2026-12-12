// CI and preview Neon branches may only be created from a named synthetic,
// schema-only parent branch, never from production (the project default).
// Fails closed: anything unreadable or unrecognised is a refusal.
//
// CLI (used by neon-create-branch-with-retry/create-branch.sh):
//   node neon-parent-guard.mjs check-parent   < parent-branch.json
//   node neon-parent-guard.mjs verify-lineage <parent-id> < child-branch.json
//   node neon-parent-guard.mjs attest <child-name> <child-id> < parent-branch.json

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isReservedBranchName } from './neon-branch-guard.mjs';

export const SYNTHETIC_PARENT_NAME_RE = /^synthetic-[a-z0-9][a-z0-9._-]*$/;

const unwrap = value => value?.branch ?? value;

export function evaluateCiParent(record) {
  const branch = unwrap(record);
  if (!branch || typeof branch !== 'object' || !branch.name || !branch.id) {
    return { ok: false, reason: 'parent-record-unreadable' };
  }
  if (isReservedBranchName(branch.name)) {
    return { ok: false, reason: 'reserved-name' };
  }
  if (!SYNTHETIC_PARENT_NAME_RE.test(branch.name)) {
    return { ok: false, reason: 'name-not-synthetic' };
  }
  if (typeof branch.default !== 'boolean') {
    return { ok: false, reason: 'default-flag-unreadable' };
  }
  if (branch.default) return { ok: false, reason: 'default-branch' };
  return { ok: true, reason: 'synthetic-parent' };
}

export function verifyChildLineage(record, parentId) {
  const branch = unwrap(record);
  if (!parentId || !branch?.parent_id) {
    return { ok: false, reason: 'lineage-unreadable' };
  }
  if (branch.parent_id !== parentId) {
    return { ok: false, reason: 'parent-mismatch' };
  }
  return { ok: true, reason: 'lineage-verified' };
}

export function attestationLines({ parent, childName, childId }) {
  const p = unwrap(parent);
  return [
    '### Neon CI branch parent attestation',
    `- child: ${childName} (${childId || 'id-unavailable'})`,
    `- parent: ${p.name} (${p.id})`,
    '- policy: synthetic schema-only parent, never production',
  ];
}

function readStdinJson() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'check-parent') {
    const result = evaluateCiParent(readStdinJson());
    if (!result.ok) {
      console.error(`Neon parent refused: ${result.reason}`);
      return 1;
    }
    return 0;
  }
  if (command === 'verify-lineage') {
    const result = verifyChildLineage(readStdinJson(), rest[0]);
    if (!result.ok) {
      console.error(`Neon branch lineage refused: ${result.reason}`);
      return 1;
    }
    return 0;
  }
  if (command === 'attest') {
    const parent = readStdinJson();
    if (!evaluateCiParent(parent).ok) return 1;
    console.log(
      attestationLines({ parent, childName: rest[0], childId: rest[1] }).join(
        '\n'
      )
    );
    return 0;
  }
  console.error('usage: neon-parent-guard.mjs <command>');
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

#!/usr/bin/env node
// CLI for the pre-promotion auth/billing journey gate (JOV-5937).
//   gate:     --range range.json --evidence a.json [--evidence b.json ...] [--override receipt.json]
//   override: override --candidate <sha> --approver <name> --reason <text> [--issue JOV-n] --out receipt.json
// Exit 0 = pass, uncommissioned, or audited manual override; exit 1 = blocked.
import { readFileSync, writeFileSync } from 'node:fs';
import { readCommissioningPolicy } from './lib/golden-path-commissioning.mjs';
import {
  createRecoveryOverride,
  evaluatePromotion,
} from './lib/promotion-journey-evidence.mjs';

const argv = process.argv.slice(2);
const sub = argv[0] === 'override' ? argv.shift() : 'gate';
const opts = { evidence: [] };
for (let i = 0; i < argv.length; i += 2) {
  const key = argv[i].replace(/^--/, '');
  if (key === 'evidence') opts.evidence.push(argv[i + 1]);
  else opts[key] = argv[i + 1];
}
const readJson = p => JSON.parse(readFileSync(p, 'utf8'));
const now = opts.now ? new Date(opts.now) : new Date();

if (sub === 'override') {
  const receipt = createRecoveryOverride({
    candidateSha: opts.candidate,
    approver: opts.approver,
    reason: opts.reason,
    issueRef: opts.issue,
    now,
  });
  writeFileSync(opts.out, `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`recovery override receipt written: ${opts.out}`);
} else {
  const evidence = [];
  let unreadableEvidence = 0;
  for (const path of opts.evidence) {
    try {
      evidence.push(readJson(path));
    } catch {
      unreadableEvidence += 1;
    }
  }
  const result = evaluatePromotion({
    range: readJson(opts.range),
    evidence,
    unreadableEvidence,
    override: opts.override ? readJson(opts.override) : null,
    now,
    commissioning: readCommissioningPolicy(opts['commissioning-policy']),
  });
  if (opts.out) writeFileSync(opts.out, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
  if (result.decision === 'uncommissioned')
    console.warn(
      '::warning::Golden Path qualification is uncommissioned. See the journey decision for the failures.'
    );
  process.exit(result.decision === 'blocked' ? 1 : 0);
}

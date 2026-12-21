#!/usr/bin/env node
/**
 * Replay labeled CI triage signals through the rule table (JOV-17530).
 *
 *   node scripts/rules-first-replay.mjs --ci <cases.json|cases.jsonl>
 *
 * Each record carries `input` (Summer's compact signal text) and the
 * reference `route` (or `expect.route`). Prints the share settled with no
 * model call, every wrong route, and the unmatched cases (candidate rules).
 * Exits 1 on any wrong route. Corpora stay outside this public repo.
 */

import { readFileSync } from 'node:fs';
import {
  classifyCiFailure,
  parseCiFailureSignal,
} from './lib/ci-failure-rules.mjs';
import { createDecisionMeter } from './lib/rules-first-decision.mjs';

/** @param {string} text */
export function parseCases(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) return JSON.parse(trimmed);
  if (trimmed.startsWith('{') && !trimmed.includes('\n{')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed.cases) ? parsed.cases : [parsed];
  }
  return trimmed
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

/** @param {readonly Record<string, any>[]} cases */
export function replayCiCases(cases) {
  const meter = createDecisionMeter({ scope: 'ci-failure-triage' });
  const wrong = [];
  for (const [index, record] of cases.entries()) {
    const id = String(record.id ?? index);
    const expected = record.route ?? record.expect?.route;
    const match = classifyCiFailure(
      parseCiFailureSignal(String(record.input ?? ''))
    );
    if (match.decidedBy === 'rule') {
      meter.recordRule(match.ruleId);
      if (match.label !== expected) {
        wrong.push({ id, expected, got: match.label, ruleId: match.ruleId });
      }
    } else {
      meter.recordUnresolved(id);
    }
  }
  return { ...meter.snapshot(), wrong };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const flag = process.argv.indexOf('--ci');
  const path = flag === -1 ? undefined : process.argv[flag + 1];
  if (!path) {
    console.error(
      'usage: node scripts/rules-first-replay.mjs --ci <cases.json|jsonl>'
    );
    process.exit(2);
  }
  const result = replayCiCases(parseCases(readFileSync(path, 'utf8')));
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.wrong.length === 0 ? 0 : 1);
}

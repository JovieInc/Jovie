#!/usr/bin/env node
/**
 * Eval-backed funding application drafting harness (Wave 1 foundation).
 * Imports the same scoring code the product uses; floors live in
 * funding-application-eval-ratchet.json and only move up.
 *
 * Usage:
 *   node --import tsx scripts/funding-loop/funding-application-eval.mjs [--update]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftFundingApplication } from '../../apps/web/lib/connectors/funding-application-draft.ts';
import { parseFundingOpportunity } from '../../apps/web/lib/connectors/funding-opportunity.ts';
import { FUNDING_OPPORTUNITY_KIND } from '../../apps/web/lib/connectors/suggested-action-kinds.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const RATCHET_PATH = join(
  ROOT,
  'scripts/funding-loop/funding-application-eval-ratchet.json'
);
const FIXTURES_DIR = join(ROOT, 'scripts/funding-loop/fixtures');

function loadRatchet() {
  return JSON.parse(readFileSync(RATCHET_PATH, 'utf8'));
}

function loadFixture(id) {
  const path = join(FIXTURES_DIR, `${id}.json`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

const FLOOR_FIELD = Object.freeze({
  minCompositeScore: 'compositeScore',
  minTailoringScore: 'tailoringScore',
  minSpecificityScore: 'specificityScore',
  minEvidenceScore: 'evidenceScore',
  minCompletenessScore: 'completenessScore',
});

function assertFloors(label, evalResult, floors) {
  const errors = [];
  for (const [floorKey, min] of Object.entries(floors)) {
    const field = FLOOR_FIELD[floorKey];
    if (!field) {
      errors.push(`${label}: unknown floor key ${floorKey}`);
      continue;
    }
    const actual = evalResult[field];
    if (typeof actual !== 'number' || actual < min) {
      errors.push(`${label}: ${field} ${actual} < floor ${min}`);
    }
  }
  return errors;
}

function monotonicUpdate(existing, observed) {
  const next = { ...existing };
  for (const [metric, value] of Object.entries(observed)) {
    const prior = next[metric];
    if (typeof prior === 'number' && value < prior) {
      throw new Error(`ratchet regression on ${metric}: ${value} < ${prior}`);
    }
    next[metric] = typeof prior === 'number' ? Math.max(prior, value) : value;
  }
  return next;
}

export function runFundingApplicationEval({ update = false } = {}) {
  const ratchet = loadRatchet();
  const errors = [];
  const updates = { ...ratchet.fixtureFloors };

  for (const [fixtureId, floors] of Object.entries(ratchet.fixtureFloors)) {
    const fixture = loadFixture(fixtureId);
    const opportunity = parseFundingOpportunity(
      FUNDING_OPPORTUNITY_KIND,
      fixture.opportunity
    );
    if (!opportunity) {
      errors.push(`${fixtureId}: opportunity payload invalid`);
      continue;
    }
    const draft = draftFundingApplication({
      creator: fixture.creator,
      opportunity,
    });
    const observed = {
      minCompositeScore: draft.eval.compositeScore,
      minTailoringScore: draft.eval.tailoringScore,
      minSpecificityScore: draft.eval.specificityScore,
      minEvidenceScore: draft.eval.evidenceScore,
      minCompletenessScore: draft.eval.completenessScore,
    };
    if (update) {
      updates[fixtureId] = monotonicUpdate(floors, observed);
    } else {
      errors.push(...assertFloors(fixtureId, draft.eval, floors));
    }
  }

  if (update && errors.length === 0) {
    const next = {
      ...ratchet,
      updatedAt: new Date().toISOString(),
      fixtureFloors: updates,
    };
    writeFileSync(RATCHET_PATH, `${JSON.stringify(next, null, 2)}\n`);
  }

  return { ok: errors.length === 0, errors, updated: update };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const update = process.argv.includes('--update');
  const result = runFundingApplicationEval({ update });
  if (!result.ok) {
    for (const error of result.errors) console.error(error);
    console.error(`funding-application-eval: FAIL (${result.errors.length})`);
    process.exit(1);
  }
  console.log(
    update
      ? 'funding-application-eval: ratchet updated'
      : 'funding-application-eval: ok'
  );
}

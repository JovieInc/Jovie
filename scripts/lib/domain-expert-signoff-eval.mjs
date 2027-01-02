#!/usr/bin/env node
/**
 * Deterministic eval harness for domain-expert sign-off contract (CI-safe).
 * node scripts/lib/domain-expert-signoff-eval.mjs [--check]
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  domainRequiresOvieForOutbound,
  evaluateSignOffReadiness,
  loadRegistry,
  routeExpertsForDomain,
  validateRegistry,
  validateSignOffRequest,
} from './domain-expert-signoff.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURES_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  'domain-expert-signoff-eval.fixtures.json'
);
const RATCHET_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  'domain-expert-signoff-eval.ratchet.json'
);

export function loadFixtures() {
  return JSON.parse(readFileSync(FIXTURES_PATH, 'utf8'));
}

export function loadRatchet() {
  return JSON.parse(readFileSync(RATCHET_PATH, 'utf8'));
}

/**
 * @param {string} [repoRoot]
 */
export function runDomainExpertSignoffEval(repoRoot = ROOT) {
  const fixtures = loadFixtures();
  const registry = loadRegistry(repoRoot);
  const registryErrors = validateRegistry(registry);
  if (registryErrors.length > 0) {
    return {
      ok: false,
      passed: 0,
      total: fixtures.cases.length,
      failures: registryErrors,
    };
  }

  const failures = [];
  let passed = 0;

  for (const fc of fixtures.cases) {
    try {
      switch (fc.kind) {
        case 'registry': {
          const errs = validateRegistry(registry);
          if (errs.length) failures.push(`${fc.id}: ${errs.join('; ')}`);
          else passed += 1;
          break;
        }
        case 'route': {
          const experts = routeExpertsForDomain(registry, fc.domainId);
          const same =
            experts.length === fc.expectExperts.length &&
            experts.every((id, i) => id === fc.expectExperts[i]);
          if (!same) {
            failures.push(
              `${fc.id}: expected [${fc.expectExperts}], got [${experts}]`
            );
          } else passed += 1;
          break;
        }
        case 'request': {
          const errs = validateSignOffRequest(fc.payload, fc.id);
          if (errs.length) failures.push(`${fc.id}: ${errs.join('; ')}`);
          else passed += 1;
          break;
        }
        case 'request-invalid': {
          const errs = validateSignOffRequest(fc.payload, fc.id);
          const hit = errs.some(e => e.includes(fc.expectError));
          if (!hit) {
            failures.push(
              `${fc.id}: expected error containing ${fc.expectError}`
            );
          } else passed += 1;
          break;
        }
        case 'readiness': {
          const result = evaluateSignOffReadiness({
            domainId: fc.domainId,
            artifactSha256: fc.artifactSha256,
            registry,
            evidenceEntries: fc.evidence,
          });
          if (result.ready !== fc.expectReady) {
            failures.push(
              `${fc.id}: ready=${result.ready}, blockers=${result.blockers.join('|')}`
            );
          } else passed += 1;
          break;
        }
        case 'outbound-flag': {
          const sensitive = domainRequiresOvieForOutbound(
            registry,
            fc.domainId
          );
          if (sensitive !== fc.expectSensitive) {
            failures.push(`${fc.id}: outboundSensitive=${sensitive}`);
          } else passed += 1;
          break;
        }
        default:
          failures.push(`${fc.id}: unknown kind ${fc.kind}`);
      }
    } catch (err) {
      failures.push(
        `${fc.id}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const ratchet = loadRatchet();
  const floor = ratchet.minPassingFixtures ?? 0;
  if (passed < floor) {
    failures.push(
      `ratchet: passed ${passed} < minPassingFixtures ${floor} (${RATCHET_PATH})`
    );
  }

  return {
    ok: failures.length === 0,
    passed,
    total: fixtures.cases.length,
    minPassingFixtures: floor,
    failures,
  };
}

export function main(argv = process.argv.slice(2)) {
  const result = runDomainExpertSignoffEval();
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.ok) {
    process.stdout.write(
      `domain-expert-signoff-eval: ok (${result.passed}/${result.total}, floor ${result.minPassingFixtures})\n`
    );
  } else {
    for (const f of result.failures) process.stderr.write(`${f}\n`);
    process.stderr.write(
      `domain-expert-signoff-eval: FAIL (${result.passed}/${result.total})\n`
    );
  }
  return result.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}

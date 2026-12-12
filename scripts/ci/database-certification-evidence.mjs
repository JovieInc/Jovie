#!/usr/bin/env node
/**
 * Validates merge-group / workflow_dispatch database certification evidence.
 * Surfaces inert junit (skipped / missing RLS) and failed integration or migration steps.
 */

import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RLS_MARKER = 'RLS access control';

/**
 * @param {string} junitXml
 */
export function parseFailedJUnitCases(junitXml) {
  const failures = [];
  for (const chunk of junitXml.split('<testcase')) {
    if (!chunk) continue;
    const tag = chunk.slice(0, chunk.indexOf('>') + 1);
    const body = chunk.slice(chunk.indexOf('>') + 1);
    const classname = tag.match(/\bclassname="([^"]*)"/)?.[1] ?? '';
    const name = tag.match(/\bname="([^"]*)"/)?.[1] ?? '';
    if (!classname && !name) continue;
    if (!/<failure\b|<error\b/.test(body)) continue;
    const message =
      body.match(/message="([^"]*)"/)?.[1] ??
      body
        .replace(/<[^>]+>/g, ' ')
        .trim()
        .slice(0, 240);
    failures.push({ classname, name, message });
  }
  return failures;
}

/**
 * @param {string} junitXml
 */
export function assessInertJUnit(junitXml) {
  const tests = (junitXml.match(/<testcase\b/g) ?? []).length;
  const skipped = (junitXml.match(/<skipped\b/g) ?? []).length;
  const hasRls = junitXml.includes(RLS_MARKER);
  if (tests === 0 || skipped > 0 || !hasRls) {
    return {
      ok: false,
      reason: `Database certification is inert: tests=${tests}, skipped=${skipped}, rls=${hasRls}`,
    };
  }
  return { ok: true, tests, skipped };
}

/**
 * @param {{
 *   junitXml: string;
 *   integrationOutcome?: string;
 *   migrationOutcome?: string;
 * }} input
 */
export function assessDatabaseCertificationEvidence(input) {
  const integrationOutcome = input.integrationOutcome ?? 'success';
  const migrationOutcome = input.migrationOutcome ?? 'success';
  const inert = assessInertJUnit(input.junitXml);
  const failures = parseFailedJUnitCases(input.junitXml);

  /** @type {string[]} */
  const errors = [];

  if (!inert.ok) {
    errors.push(inert.reason);
  }

  if (integrationOutcome !== 'success') {
    errors.push(
      `Database integration certification step outcome=${integrationOutcome}`
    );
    for (const failure of failures) {
      errors.push(
        `::error::Integration test failed: ${failure.classname} > ${failure.name} — ${failure.message}`
      );
    }
    if (failures.length === 0) {
      errors.push(
        '::error::Integration tests failed but junit report contains no <failure> entries (check step logs for Vitest output)'
      );
    }
  }

  if (migrationOutcome !== 'success') {
    errors.push(
      `::error::Prior-release migration compatibility step outcome=${migrationOutcome} (see Apply branch migrations and verify prior-release upgrade logs)`
    );
  }

  if (errors.length === 0) {
    return {
      ok: true,
      message: `Database certification executed ${inert.tests} tests with zero skips.`,
    };
  }

  return { ok: false, errors };
}

function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--junit') out.junit = argv[++i];
    else if (arg === '--integration-outcome')
      out.integrationOutcome = argv[++i];
    else if (arg === '--migration-outcome') out.migrationOutcome = argv[++i];
  }
  return out;
}

export function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.junit) {
    console.error(
      'Usage: database-certification-evidence.mjs --junit <path> [--integration-outcome success|failure] [--migration-outcome success|failure]'
    );
    process.exit(2);
  }

  const junitXml = readFileSync(args.junit, 'utf8');
  const result = assessDatabaseCertificationEvidence({
    junitXml,
    integrationOutcome: args.integrationOutcome ?? 'success',
    migrationOutcome: args.migrationOutcome ?? 'success',
  });

  if (result.ok) {
    console.log(result.message);
    return;
  }

  for (const line of result.errors) {
    if (line.startsWith('::error::')) console.error(line);
    else console.error(`::error::${line}`);
  }
  process.exit(1);
}

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main();
}

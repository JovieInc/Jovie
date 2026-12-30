#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/approval-escalation-count-baseline.json","semantic":"shrink-only","id":"approval-escalation-count","check":"node scripts/approval-escalation-check.mjs"}
/**
 * Factory check for the approval escalation ladder.
 *
 * Fails when:
 * - the domain-owner registry is unsound
 * - a twice-answered escalation is not codified
 * - the open escalation count grew
 * - a PR body or added line pings Tim without an Escalation-ladder: receipt
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  loadCountBaseline,
  loadLedger,
  scanDirectTimPings,
  validateLedger,
} from './lib/approval-escalation.mjs';
import {
  loadDomainOwners,
  loadOwnershipRoles,
  validateDomainOwners,
} from './lib/domain-owners.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COUNT_BASELINE = 'scripts/approval-escalation-count-baseline.json';

/**
 * @param {string} root
 */
export function readPrBody(root = ROOT) {
  if (process.env.PR_BODY) return process.env.PR_BODY;
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath && existsSync(eventPath)) {
    try {
      const event = JSON.parse(readFileSync(eventPath, 'utf8'));
      return event?.pull_request?.body ?? '';
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * @param {string} root
 * @returns {Array<{ file: string, line: string }>}
 */
export function addedLinesFromDiff(root = ROOT) {
  try {
    const diff = execFileSync(
      'git',
      ['diff', '--unified=0', 'origin/main...HEAD'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const rows = [];
    let file = '';
    for (const line of diff.split('\n')) {
      if (line.startsWith('+++ b/')) {
        file = line.slice(6);
        continue;
      }
      if (line.startsWith('+') && !line.startsWith('+++')) {
        rows.push({ file, line: line.slice(1) });
      }
    }
    return rows;
  } catch {
    return [];
  }
}

/**
 * @param {{
 *   root?: string,
 *   body?: string,
 *   addedLines?: Array<{ file: string, line: string }>,
 * }} [options]
 */
export function runApprovalEscalationCheck(options = {}) {
  const root = options.root ?? ROOT;
  const problems = [];
  if (!existsSync(resolve(root, COUNT_BASELINE))) {
    problems.push(`${COUNT_BASELINE}: missing`);
  }
  problems.push(
    ...validateDomainOwners(loadDomainOwners(root), loadOwnershipRoles(root))
  );
  problems.push(...validateLedger(loadLedger(root), loadCountBaseline(root)));
  problems.push(
    ...scanDirectTimPings({
      body: options.body ?? readPrBody(root),
      addedLines: options.addedLines ?? addedLinesFromDiff(root),
    })
  );
  return problems;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const problems = runApprovalEscalationCheck();
  if (problems.length) {
    for (const problem of problems)
      console.error(`approval-escalation: ${problem}`);
    process.exit(1);
  }
  console.log('approval-escalation: ok');
}

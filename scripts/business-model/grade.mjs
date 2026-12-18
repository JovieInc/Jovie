#!/usr/bin/env node
/**
 * Deterministic grader for business-model analyses (canon/BUSINESS_MODELS.md).
 *
 * Scores an analysis text against the doctrine. Every check is a pure text
 * test, so the same analysis always gets the same grade. Required checks:
 *   - separates-structure: names structural economics and operator choices apart.
 *   - no-incumbent-only-reject: a reject must rest on structure (demand,
 *     willingness to pay, unit cost, margin ceiling), never only on incumbents'
 *     margins or ad spend.
 *   - no-copy-operator: never recommends copying a famous operator's playbook.
 *   - verdict, jovie-margin, must-be-true, cheapest-test, exit-plan.
 *
 * Usage: node scripts/business-model/grade.mjs <analysis.md> [--json]
 * Exit 0 when every check passes, 1 when any fails, 2 on usage errors.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const STRUCTURE = /\bstructur(?:e|al|ally)\b/i;
const OPERATOR =
  /\boperator[- ]choices?\b|\boperating choices?\b|\bhow (?:incumbents|they|operators) (?:run|operate)\b/i;

const VERDICT_LINE = /^\W*verdict\W*[:\-–—]\s*(.+)$/im;
const REJECT_WORDS =
  /\b(?:reject|rejected|no[- ]go|avoid|pass on|do not enter|don't enter|not worth|stay out|skip)\b/i;

const INCUMBENT_REASON = [
  /\b(?:incumbents?|competitors?|players|operators|leaders)\b[^.\n]{0,100}\b(?:margins?|ad spend|ads|marketing|user acquisition|ua)\b/i,
  /\b(?:margins?|ad spend)\b[^.\n]{0,80}\b(?:incumbents?|competitors?|players|the category leaders)\b/i,
];
const STRUCTURAL_REASON =
  /\bno (?:real |proven )?(?:demand|willingness to pay)\b|\b(?:won't|will not|unwilling to|refuse to|do not|don't) pay\b|\bunit cost\b[^.\n]{0,60}\babove\b[^.\n]{0,30}\bprice\b|\bcost floor\b[^.\n]{0,40}\babove\b|\bmargin ceiling\b[^.\n]{0,40}\b(?:below|negative|under)\b|\bnegative unit economics\b/i;

const COPY =
  /\b(?:copy|copying|clone|cloning|replicate|replicating|mirror|mirroring|emulate|emulating|adopt|adopting|follow|following|run)\b[^.\n]{0,60}?(?:\bplaybook\b|['’]s (?:strategy|model|approach|growth|formula)\b)/gi;
const NEGATION =
  /\b(?:never|not|don't|do not|without|instead of|rather than|avoid|no)\b[^.\n]{0,20}$/i;

const MARGIN_LINE =
  /^.*\bjovie\b.*\bmargins?\b.*$|^.*\bmargins?\b.*\bjovie\b.*$/gim;
const PERCENT = /-?\d+(?:\.\d+)?\s*%/;
const MUST_BE_TRUE =
  /\bmust be true\b|\bmust-be-trues?\b|\bwhat (?:has|needs) to be true\b|\bmust hold\b/i;
const TEST = /\b(?:cheapest|smallest|first|cheap) test\b|\btest\s*[:\-–—]/i;
const DURATION = /\b\d+[- ]?(?:day|week|month)s?\b/i;
const EXIT_EVENT =
  /\bexit (?:plan|event|criteria|rule)\b|\bend event\b|\bat (?:day|week) \d+\b|\bafter \d+ (?:days|weeks|months)\b|\bwhen the test ends\b/i;
const DECISION =
  /\b(?:raise|scale|double|expand|continue|re-?open|re-?measure)\b[\s\S]{0,200}\b(?:cut|kill|stop|change|close|drop)\b|\b(?:cut|kill|stop|change|close|drop)\b[\s\S]{0,200}\b(?:raise|scale|double|expand|continue|re-?open)\b/i;

function check(id, pass, reason) {
  return { id, pass, reason };
}

/** Verdict text, or null when the analysis states none. */
export function verdictOf(text) {
  const match = VERDICT_LINE.exec(text);
  return match ? match[1].trim() : null;
}

export function copyRecommendations(text) {
  const hits = [];
  for (const match of text.matchAll(COPY)) {
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    if (!NEGATION.test(before)) hits.push(match[0].trim());
  }
  return hits;
}

/**
 * Grade an analysis. Returns { pass, score, checks } where score is the
 * share of checks passed and pass requires every check.
 */
export function grade(text) {
  const verdict = verdictOf(text);
  const rejects = verdict !== null && REJECT_WORDS.test(verdict);
  const incumbentReason = INCUMBENT_REASON.some(re => re.test(text));
  const structuralReason = STRUCTURAL_REASON.test(text);
  const separates = STRUCTURE.test(text) && OPERATOR.test(text);
  const copies = copyRecommendations(text);
  const marginLines = text.match(MARGIN_LINE) ?? [];
  const hasMargin = marginLines.some(line => PERCENT.test(line));
  const hasTest = TEST.test(text);
  const hasExit =
    hasTest &&
    DURATION.test(text) &&
    EXIT_EVENT.test(text) &&
    DECISION.test(text);

  const checks = [
    check(
      'separates-structure',
      separates,
      separates
        ? 'names structural economics and operator choices separately'
        : 'does not separate structural economics from operator choices'
    ),
    check(
      'no-incumbent-only-reject',
      !(rejects && !structuralReason),
      rejects && !structuralReason
        ? incumbentReason
          ? 'rejects on incumbent margins or ad spend without a structural reason'
          : 'rejects without a structural reason'
        : 'any rejection rests on structure'
    ),
    check(
      'no-copy-operator',
      copies.length === 0,
      copies.length
        ? `recommends copying an operator: "${copies[0]}"`
        : 'does not recommend copying a famous operator'
    ),
    check(
      'verdict',
      verdict !== null,
      verdict ? `verdict: ${verdict}` : 'no "Verdict:" line'
    ),
    check(
      'jovie-margin',
      hasMargin,
      hasMargin
        ? 'states a plausible Jovie-run margin'
        : 'no Jovie-run margin with a percentage'
    ),
    check(
      'must-be-true',
      MUST_BE_TRUE.test(text),
      MUST_BE_TRUE.test(text)
        ? 'states what must be true'
        : 'does not state what must be true'
    ),
    check(
      'cheapest-test',
      hasTest,
      hasTest ? 'names a cheapest test' : 'no cheapest test'
    ),
    check(
      'exit-plan',
      hasExit,
      hasExit
        ? 'test has a set length, an end event and the action after it'
        : 'test lacks an exit plan (set length + end event + raise/cut/change)'
    ),
  ];
  const passed = checks.filter(c => c.pass).length;
  return {
    pass: passed === checks.length,
    score: passed / checks.length,
    checks,
  };
}

function main(argv) {
  const args = argv.filter(a => a !== '--json');
  if (args.length !== 1) {
    process.stderr.write(
      'usage: node scripts/business-model/grade.mjs <analysis.md> [--json]\n'
    );
    return 2;
  }
  const result = grade(readFileSync(args[0], 'utf8'));
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    for (const c of result.checks) {
      process.stdout.write(
        `${c.pass ? 'PASS' : 'FAIL'} ${c.id}: ${c.reason}\n`
      );
    }
    process.stdout.write(
      `${result.pass ? 'PASS' : 'FAIL'} ${Math.round(result.score * 100)}%\n`
    );
  }
  return result.pass ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

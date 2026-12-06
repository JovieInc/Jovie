#!/usr/bin/env node
/**
 * Writing-quality eval for the customer changelog.
 *
 *   node scripts/changelog-writing-eval.mjs --calibrate   planted-bad and good cases; exit 1 unless every bad case is caught and every good case passes
 *   node scripts/changelog-writing-eval.mjs --published   score every entry /changelog shows today (report only; --strict exits 1 on any revise)
 *
 * Options: --json FILE writes the full results. The judge authenticates with
 * VERCEL_OIDC_TOKEN (pulled by the workflow with its existing Vercel token);
 * without it every judged entry is "blocked", which never counts as a pass.
 * Rules and rubric: docs/CHANGELOG_PUBLICATION.md ("Writing eval").
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import {
  estimateJudgeCost,
  evaluateChangelogEntries,
  gatewayJudgeTransport,
  JUDGE_MODEL,
  JUDGE_RUBRIC_VERSION,
  scoreCalibration,
} from './lib/changelog-writing-judge.mjs';
import { renderedCustomerEntries } from './lib/customer-changelog-editorial.mjs';

const CORPUS = new URL(
  './lib/__tests__/fixtures/changelog-writing-corpus.json',
  import.meta.url
);
const args = process.argv.slice(2);
const option = name =>
  args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const mode = args.includes('--published') ? 'published' : 'calibrate';
const read = path => JSON.parse(readFileSync(path, 'utf8'));

const entries =
  mode === 'calibrate'
    ? read(CORPUS).cases
    : renderedCustomerEntries({
        markdown: readFileSync('CHANGELOG.md', 'utf8'),
        overlay: read('apps/web/data/customer-changelog-editorial.json'),
        migrations: read(
          'apps/web/data/customer-changelog-permalink-migrations.json'
        ),
      });

const transport = gatewayJudgeTransport(process.env.VERCEL_OIDC_TOKEN);
const results = await evaluateChangelogEntries(entries, transport);
const cost = estimateJudgeCost(results);

const scoreLine = result =>
  result.verdict
    ? Object.entries(result.verdict.scores)
        .map(([dimension, score]) => `${dimension} ${score}`)
        .join(', ')
    : 'no verdict';
const lines = [
  `## Changelog writing eval (${mode})`,
  '',
  `Judge ${JUDGE_MODEL}, rubric ${JUDGE_RUBRIC_VERSION}. ${results.length} entries, about ${cost.inputTokens + cost.outputTokens} tokens, about $${cost.dollars.toFixed(4)}.`,
  '',
];
let failed = false;
if (mode === 'calibrate') {
  const summary = scoreCalibration(results);
  failed = !summary.ok;
  lines.push(
    `Good entries passed: ${summary.goodPassed}/${summary.good}. Planted bad entries caught: ${summary.badCaught}/${summary.bad}. Judge unreachable: ${summary.blocked}.`,
    ''
  );
  for (const miss of summary.misses)
    lines.push(`- MISS ${miss.id} (${miss.kind}): ${miss.fixes.join(' | ')}`);
} else {
  const revise = results.filter(result => result.status !== 'pass');
  failed =
    results.some(result => result.status === 'blocked') ||
    (args.includes('--strict') && revise.length > 0);
  lines.push(
    `${results.length - revise.length}/${results.length} entries pass.`,
    ''
  );
}
lines.push('| Entry | Status | Scores | Fixes |', '| --- | --- | --- | --- |');
for (const result of results) {
  const cell = text => String(text).replaceAll('|', '/').replaceAll('\n', ' ');
  lines.push(
    `| ${cell(result.entry.id)} | ${result.status}${result.entry.expect ? ` (expect ${result.entry.expect})` : ''} | ${cell(scoreLine(result))} | ${cell(result.fixes.join('; ') || '-')} |`
  );
}
const report = `${lines.join('\n')}\n`;
process.stdout.write(report);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
const jsonPath = option('--json');
if (jsonPath)
  writeFileSync(
    jsonPath,
    `${JSON.stringify({ mode, model: JUDGE_MODEL, rubric: JUDGE_RUBRIC_VERSION, cost, results }, null, 2)}\n`
  );
if (failed) {
  console.error(
    mode === 'calibrate'
      ? '::error::Changelog writing eval calibration failed: a planted bad entry passed, a good entry failed, or the judge was unreachable.'
      : '::error::Changelog writing eval could not judge every published entry.'
  );
  process.exit(1);
}

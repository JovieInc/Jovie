#!/usr/bin/env node
/**
 * Deterministic writing-quality check for the customer changelog.
 *
 *   node scripts/changelog-writing-eval.mjs --calibrate   planted-bad and good rule cases; exit 1 unless every rule case matches its expected result
 *   node scripts/changelog-writing-eval.mjs --published   check every artist entry /changelog shows today (report only; --strict exits 1 on any revise)
 *
 * Options:
 *   --json FILE     write full results JSON
 *   --audience A    artists (default), developers, or all (for --published)
 *   --llm-judge     opt-in legacy AI Gateway judge (requires VERCEL_OIDC_TOKEN)
 *
 * Rules: docs/CHANGELOG_PUBLICATION.md.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { changelogWritingProblems } from './lib/changelog-filter-rules.mjs';
import { renderedCustomerEntries } from './lib/customer-changelog-editorial.mjs';

const CORPUS = new URL(
  './lib/__tests__/fixtures/changelog-writing-corpus.json',
  import.meta.url
);
const args = process.argv.slice(2);
const option = name =>
  args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const mode = args.includes('--published') ? 'published' : 'calibrate';
const audience = option('--audience') ?? 'artists';
const useLlmJudge = args.includes('--llm-judge');
const read = path => JSON.parse(readFileSync(path, 'utf8'));

const entries =
  mode === 'calibrate'
    ? read(CORPUS).cases.filter(entry => useLlmJudge || entry.catch !== 'judge')
    : renderedCustomerEntries({
        markdown: readFileSync('CHANGELOG.md', 'utf8'),
        overlay: read('apps/web/data/customer-changelog-editorial.json'),
        migrations: read(
          'apps/web/data/customer-changelog-permalink-migrations.json'
        ),
        audience,
      });

let results;
let headerMeta;
if (useLlmJudge) {
  const {
    estimateJudgeCost,
    evaluateChangelogEntries,
    gatewayJudgeTransport,
    JUDGE_MODEL,
    JUDGE_RUBRIC_VERSION,
  } = await import('./lib/changelog-writing-judge.mjs');
  const transport = gatewayJudgeTransport(process.env.VERCEL_OIDC_TOKEN);
  results = await evaluateChangelogEntries(entries, transport);
  const cost = estimateJudgeCost(results);
  headerMeta = `Judge ${JUDGE_MODEL}, rubric ${JUDGE_RUBRIC_VERSION}. ${results.length} entries, about ${cost.inputTokens + cost.outputTokens} tokens, about $${cost.dollars.toFixed(4)}.`;
} else {
  results = entries.map(entry => {
    const fixes = changelogWritingProblems({
      headline: entry.headline,
      lead: entry.lead,
      audience: entry.audience ?? (mode === 'published' ? audience : 'artists'),
    });
    return {
      entry,
      status: fixes.length ? 'revise' : 'pass',
      fixes,
      verdict: null,
    };
  });
  headerMeta = `Deterministic rules (zero LLM calls). ${results.length} entries.`;
}

const lines = [`## Changelog writing check (${mode})`, '', headerMeta, ''];
let failed = false;
if (mode === 'calibrate') {
  const misses = [];
  let good = 0;
  let goodPassed = 0;
  let bad = 0;
  let badCaught = 0;
  for (const result of results) {
    if (result.entry.expect === 'pass') {
      good += 1;
      if (result.status === 'pass') goodPassed += 1;
      else
        misses.push({
          id: result.entry.id,
          kind: 'false-fail',
          fixes: result.fixes,
        });
    } else {
      bad += 1;
      if (result.status === 'revise') badCaught += 1;
      else
        misses.push({
          id: result.entry.id,
          kind: result.status === 'blocked' ? 'blocked' : 'missed-bad',
          fixes: result.fixes,
        });
    }
  }
  failed = misses.length > 0;
  lines.push(
    `Good entries passed: ${goodPassed}/${good}. Planted bad entries caught: ${badCaught}/${bad}.`,
    ''
  );
  for (const miss of misses)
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
lines.push('| Entry | Status | Fixes |', '| --- | --- | --- |');
for (const result of results) {
  const cell = text => String(text).replaceAll('|', '/').replaceAll('\n', ' ');
  lines.push(
    `| ${cell(result.entry.id)} | ${result.status}${result.entry.expect ? ` (expect ${result.entry.expect})` : ''} | ${cell(result.fixes.join('; ') || '-')} |`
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
    `${JSON.stringify({ mode, deterministic: !useLlmJudge, results }, null, 2)}\n`
  );
if (failed) {
  console.error(
    mode === 'calibrate'
      ? '::error::Changelog writing check calibration failed.'
      : '::error::Changelog writing check found entries that need revision.'
  );
  process.exit(1);
}

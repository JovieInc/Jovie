#!/usr/bin/env node
// On-demand only. Uses the shared GitHub CLI transport and the declared workflow
// triggers. GitHub cannot identify successful jobs that made no state change.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { clientApi, countRuns } from './ci-trigger-budget.mjs';

const HOUR = 3_600_000;
const HOURS = 7 * 24;

export function inventory({ api, repo, workflows, now = Date.now() }) {
  const end = Math.floor(now / HOUR) * HOUR;
  const from = new Date(end - HOURS * HOUR);
  const to = new Date(end - 1000);
  const rows = Object.entries(workflows).map(([file, { triggers }]) => {
    const endpoint = `repos/${repo}/actions/workflows/${encodeURIComponent(file)}/runs`;
    const total = countRuns(api, endpoint, from, to);
    const skipped = total
      ? countRuns(api, endpoint, from, to, '&status=skipped')
      : 0;
    return { file, triggers, total, skipped };
  });
  return { from, end: new Date(end), rows };
}

export function report({ from, end, rows }) {
  return [
    `GitHub Actions from ${from.toISOString()} to ${end.toISOString()} (exclusive).`,
    '',
    'Skip share measures GitHub’s all-jobs-skipped conclusion. Successful no-ops require workflow-specific receipts.',
    '',
    '| Workflow | Declared triggers | Runs | Skipped |',
    '| --- | --- | ---: | ---: |',
    ...rows.map(({ file, triggers, total, skipped }) => {
      const share = total ? `${((100 * skipped) / total).toFixed(1)}%` : '—';
      return `| ${file} | ${triggers.join(', ')} | ${total} | ${share} |`;
    }),
    '',
  ].join('\n');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { workflows } = JSON.parse(
    readFileSync(new URL('./ci-trigger-registry.json', import.meta.url), 'utf8')
  );
  const repo = process.env.GITHUB_REPOSITORY || 'JovieInc/Jovie';
  process.stdout.write(report(inventory({ api: clientApi, repo, workflows })));
}

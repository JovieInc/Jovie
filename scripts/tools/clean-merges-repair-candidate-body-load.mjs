#!/usr/bin/env node
// api-budget: github-actions-token 280/hr - one-off cohort audit: GraphQL batch per 50 repair-candidate fix PRs (manual run, same caps as clean-merges report)
// api-budget: github-app-graphql 12/hr - one GraphQL batch per 50 PRs when run on the App token
/**
 * Batch-load PR bodies for all repair-candidate fix merges for the 552 cohort.
 * Used for coverage-complete official known-repair counts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createGitHubClient,
  pullRequestField,
} from '../../packages/api-client/github.ts';
import { readMerges } from '../clean-merges.mjs';
import {
  FIX_FORWARD_WINDOW_HOURS,
  findFixForwards,
  isFixForwardCandidate,
} from '../lib/clean-merges-fix-forward.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../../..');

function repairCandidateSet(merges, cohortPrs) {
  const set = new Set();
  for (const later of merges) {
    if (!isFixForwardCandidate(later)) continue;
    for (const originPr of cohortPrs) {
      const origin = merges.find(m => m.pr === originPr);
      if (!origin) continue;
      const hours = (later.ts - origin.ts) / 3600;
      if (hours > 0 && hours <= FIX_FORWARD_WINDOW_HOURS) set.add(later.pr);
    }
  }
  return set;
}

async function batchBodies(prs, { token, repo = 'JovieInc/Jovie' }) {
  const github = createGitHubClient({ token });
  const [owner, name] = repo.split('/');
  const fetchOpts = {
    priority:
      /** @type {import('../../packages/api-client/contract.ts').PriorityName} */ (
        'merge'
      ),
    cacheTtlMs: 300_000,
  };
  let read = 0;
  let failed = 0;
  const ordered = [...prs].sort((a, b) => a - b);
  for (let i = 0; i < ordered.length; i += 50) {
    const chunk = ordered.slice(i, i + 50).map(String);
    try {
      const result = await github.batch(
        chunk,
        pullRequestField(owner, name, 'number body'),
        fetchOpts
      );
      for (const pr of ordered.slice(i, i + 50)) {
        if (result.get(String(pr))) read += 1;
        else failed += 1;
      }
    } catch (error) {
      failed += chunk.length;
      throw error;
    }
  }
  return { read, failed, total: ordered.length };
}

async function main() {
  const cohort = JSON.parse(
    readFileSync(
      '/cursor/stores/bc-0f40abf5-e685-5343-875b-dbe8f2c75271/internal/experiments/clean-rate-sample/cohort-552-prs.json',
      'utf8'
    )
  );
  const cohortPrs = cohort.merges.map(row => row.pr);
  const cohortSet = new Set(cohortPrs);
  const merges = readMerges({ ref: 'origin/main', sinceDays: 14 });
  for (const row of merges) {
    row.mergeBody = row.body ?? '';
    row.prBody = '';
    row.prBodyFetchStatus = 'not_attempted';
  }
  const candidates = repairCandidateSet(merges, cohortPrs);
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    console.error('GH_TOKEN required');
    process.exit(1);
  }
  const load = await batchBodies(candidates, { token });
  const { loadGithubPrBodies } = await import('../clean-merges.mjs');
  await loadGithubPrBodies(merges);
  const bodiesRead = merges.filter(
    row => candidates.has(row.pr) && row.prBodyFetchStatus === 'ok'
  ).length;
  const bodiesUnread = candidates.size - bodiesRead;
  const { links, evidenceUnavailable } = findFixForwards(merges, {
    evidenceMode: 'pr-body',
  });
  const confirmed = new Set();
  const possible = new Set();
  for (const link of links) {
    if (!cohortSet.has(link.originPr)) continue;
    if (link.strength === 'confirmed') confirmed.add(link.originPr);
    if (link.strength === 'possible') possible.add(link.originPr);
  }
  const confirmedOrigins = new Set(
    links.filter(l => l.strength === 'confirmed').map(l => l.originPr)
  );
  const possibleOrigins = new Set(
    links.filter(l => l.strength === 'possible').map(l => l.originPr)
  );
  const unavailableOrigins = new Set();
  for (const row of evidenceUnavailable) {
    if (!cohortSet.has(row.originPr)) continue;
    if (
      confirmedOrigins.has(row.originPr) ||
      possibleOrigins.has(row.originPr)
    ) {
      continue;
    }
    unavailableOrigins.add(row.originPr);
  }
  for (const originPr of cohortPrs) {
    if (confirmed.has(originPr) || possible.has(originPr)) continue;
    const needsBody = [...candidates].some(fixPr => {
      const later = merges.find(m => m.pr === fixPr);
      const origin = merges.find(m => m.pr === originPr);
      if (!later || !origin) return false;
      const hours = (later.ts - origin.ts) / 3600;
      return (
        hours > 0 &&
        hours <= FIX_FORWARD_WINDOW_HOURS &&
        later.prBodyFetchStatus !== 'ok'
      );
    });
    if (needsBody) unavailableOrigins.add(originPr);
  }

  const out = {
    generatedAt: new Date().toISOString(),
    repairCandidateFixPrs: candidates.size,
    bodiesRead,
    bodiesUnread,
    coverageComplete: bodiesUnread === 0,
    knownRepairConfirmedOrigins:
      bodiesUnread === 0 ? confirmed.size : { atLeast: confirmed.size },
    knownRepairPossibleOrigins:
      bodiesUnread === 0
        ? [...possible].filter(p => !confirmed.has(p)).length
        : { atLeast: [...possible].filter(p => !confirmed.has(p)).length },
    fixForwardEvidenceUnavailableOrigins: unavailableOrigins.size,
    confirmedOriginPrs: [...confirmed].sort((a, b) => a - b),
    possibleOnlyOriginPrs: [...possible]
      .filter(p => !confirmed.has(p))
      .sort((a, b) => a - b),
    apiBatch: load,
  };
  const path = resolve(
    root,
    'docs/metrics/.clean-merges-repair-candidate-coverage.json'
  );
  writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
  console.log(JSON.stringify(out, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

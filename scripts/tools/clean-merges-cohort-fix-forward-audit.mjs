#!/usr/bin/env node
/**
 * Hand-check table (13 repair edges) + fix-forward counts for the 552-merge cohort.
 * Official scoring: GitHub PR bodies on fix/revert candidates (loadGithubPrBodies).
 *
 *   node scripts/tools/clean-merges-cohort-fix-forward-audit.mjs --cohort path/to/cohort-552-prs.json
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadGithubPrBodies,
  parseReportNowMs,
  readMerges,
} from '../clean-merges.mjs';
import {
  classifyFixForwardRepairStrength,
  FIX_FORWARD_WINDOW_HOURS,
  findFixForwards,
  isFixForwardCandidate,
} from '../lib/clean-merges-fix-forward.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../../..');

function arg(name, fallback = '') {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
}

function gitMergeBody(pr) {
  try {
    const sha = execFileSync(
      'git',
      ['log', 'origin/main', '--grep', `(#${pr})`, '-1', '--pretty=%H'],
      { cwd: root, encoding: 'utf8' }
    ).trim();
    if (!sha) return '';
    return execFileSync('git', ['show', '-s', '--pretty=%B', sha], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
  } catch {
    return '';
  }
}

function loadFixturePrBodies() {
  const path = resolve(
    root,
    'scripts/fixtures/clean-merges-fix-forward-pr-bodies.json'
  );
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  return parsed.bodies ?? {};
}

function evidenceSnippet(text, originPr, max = 100) {
  const lines = `${text}`.split('\n');
  const hit =
    lines.find(line => new RegExp(`#${originPr}\\b`).test(line)) ??
    lines.find(line => /follow-up|Since|Before:|added/i.test(line));
  const raw = (hit ?? text).replace(/\s+/g, ' ').trim();
  return raw.length > max ? `${raw.slice(0, max)}…` : raw || '—';
}

function handExpected(label) {
  if (label === 'real') return 'confirmed';
  if (label === 'possible') return 'possible';
  return null;
}

function countErrors(rows, modeKey) {
  let fp = 0;
  let fnConfirmed = 0;
  let fnPossible = 0;
  for (const row of rows) {
    const hand = handExpected(row.hand);
    const got =
      row[modeKey] === 'null' || row[modeKey] === 'unavailable'
        ? null
        : row[modeKey];
    if (hand === null) {
      if (got === 'confirmed' || got === 'possible') fp += 1;
      continue;
    }
    if (hand === 'confirmed' && got !== 'confirmed') fnConfirmed += 1;
    if (hand === 'possible' && got !== 'possible' && got !== 'confirmed') {
      fnPossible += 1;
    }
  }
  return { fp, fnConfirmed, fnPossible };
}

function filterUnavailable(evidenceUnavailable, links) {
  const confirmedOrigins = new Set(
    links.filter(l => l.strength === 'confirmed').map(l => l.originPr)
  );
  const possibleOrigins = new Set(
    links.filter(l => l.strength === 'possible').map(l => l.originPr)
  );
  return evidenceUnavailable.filter(
    row =>
      !confirmedOrigins.has(row.originPr) && !possibleOrigins.has(row.originPr)
  );
}

async function main() {
  const cohortPath = arg(
    '--cohort',
    '/cursor/stores/bc-0f40abf5-e685-5343-875b-dbe8f2c75271/internal/experiments/clean-rate-sample/cohort-552-prs.json'
  );
  const ref = arg('--ref', 'origin/main');
  parseReportNowMs('2026-12-28T02:00:00.000Z');
  const fixtureBodies = loadFixturePrBodies();

  const fixtures = JSON.parse(
    readFileSync(
      resolve(root, 'scripts/fixtures/clean-merges-fix-forward-pairs.json'),
      'utf8'
    )
  );
  const labeled = fixtures.pairs.filter(p => p.label !== 'unknown');

  const tableRows = [];
  for (const pair of labeled) {
    const mergeBody = gitMergeBody(pair.laterPr) || pair.laterMergeBody || '';
    const prBody = fixtureBodies[String(pair.laterPr)] ?? pair.laterBody ?? '';
    const msgOnly =
      classifyFixForwardRepairStrength(
        mergeBody,
        pair.originPr,
        pair.laterSubject
      ) ?? 'null';
    const prBodyScore = prBody
      ? (classifyFixForwardRepairStrength(
          prBody,
          pair.originPr,
          pair.laterSubject
        ) ?? 'null')
      : 'unavailable';
    tableRows.push({
      edge: pair.id,
      originPr: pair.originPr,
      fixPr: pair.laterPr,
      hand: pair.label,
      mergeMessageOnly: msgOnly,
      prBodyOfficial: prBodyScore,
      evidence: prBody
        ? evidenceSnippet(prBody, pair.originPr)
        : evidenceSnippet(mergeBody, pair.originPr),
    });
  }

  const cohort = JSON.parse(readFileSync(cohortPath, 'utf8'));
  const cohortPrs = new Set(cohort.merges.map(row => row.pr));
  const merges = readMerges({ ref, sinceDays: 12 });
  for (const row of merges) {
    row.mergeBody = row.body ?? '';
  }
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const prBodyLoad = { attempted: Boolean(token), failed: 0, ok: 0 };
  if (token) {
    await loadGithubPrBodies(merges);
  } else {
    prBodyLoad.attempted = false;
  }
  const repairCandidates = new Set();
  for (const later of merges) {
    if (!isFixForwardCandidate(later)) continue;
    for (const originPr of cohortPrs) {
      const origin = merges.find(m => m.pr === originPr);
      if (!origin) continue;
      const hours = (later.ts - origin.ts) / 3600;
      if (hours > 0 && hours <= FIX_FORWARD_WINDOW_HOURS) {
        repairCandidates.add(later.pr);
      }
    }
  }
  prBodyLoad.repairCandidateFixPrs = repairCandidates.size;
  prBodyLoad.bodiesReadOnCandidates = [...repairCandidates].filter(pr => {
    const row = merges.find(m => m.pr === pr);
    return row?.prBodyFetchStatus === 'ok';
  }).length;
  prBodyLoad.bodiesUnreadOnCandidates =
    repairCandidates.size - prBodyLoad.bodiesReadOnCandidates;
  prBodyLoad.coverageComplete = prBodyLoad.bodiesUnreadOnCandidates === 0;
  if (arg('--allow-fixture-bodies', '') === '1') {
    for (const row of merges) {
      const cached = fixtureBodies[String(row.pr)];
      if (cached && row.prBodyFetchStatus !== 'ok') {
        row.prBody = cached;
        row.prBodyFetchStatus = 'ok';
      }
    }
    prBodyLoad.fixtureBodiesApplied = Object.keys(fixtureBodies).length;
  }
  prBodyLoad.ok = merges.filter(row => row.prBodyFetchStatus === 'ok').length;
  prBodyLoad.failed = merges.filter(
    row => row.prBodyFetchStatus === 'failed'
  ).length;
  if (!token) {
    prBodyLoad.note =
      'GH_TOKEN missing or invalid; cohort official counts require loadGithubPrBodies on all repair-candidate fix PRs';
  }

  const { links: prLinks, evidenceUnavailable } = findFixForwards(merges, {
    evidenceMode: 'pr-body',
  });
  const unavailableFiltered = filterUnavailable(evidenceUnavailable, prLinks);
  const { links: msgLinks } = findFixForwards(merges, {
    evidenceMode: 'merge-message',
  });

  const cohortConfirmed = new Set();
  const cohortPossible = new Set();
  const cohortUnavailable = new Set();
  for (const link of prLinks) {
    if (!cohortPrs.has(link.originPr)) continue;
    if (link.strength === 'confirmed') cohortConfirmed.add(link.originPr);
    if (link.strength === 'possible') cohortPossible.add(link.originPr);
  }
  for (const row of unavailableFiltered) {
    if (cohortPrs.has(row.originPr)) cohortUnavailable.add(row.originPr);
  }

  const bareOrigins = new Set();
  const FIX = /^(fix|revert|hotfix|docs)\b|\bfollow-up\b/i;
  for (const later of merges) {
    if (!FIX.test(later.subject)) continue;
    const text = `${later.subject}\n${later.mergeBody}`;
    for (const match of text.matchAll(/#(\d{3,6})\b/g)) {
      const originPr = Number(match[1]);
      if (!cohortPrs.has(originPr)) continue;
      const origin = merges.find(r => r.pr === originPr);
      if (!origin) continue;
      const hours = (later.ts - origin.ts) / 3600;
      if (hours > 0 && hours <= 72) bareOrigins.add(originPr);
    }
  }

  const out = {
    generatedAt: new Date().toISOString(),
    prBodyLoad,
    table13: tableRows,
    errorsVsHand: {
      mergeMessageOnly: countErrors(
        tableRows.map(r => ({
          hand: r.hand,
          msg: r.mergeMessageOnly === 'null' ? null : r.mergeMessageOnly,
        })),
        'msg'
      ),
      prBodyOfficial: countErrors(
        tableRows.map(r => ({
          hand: r.hand,
          pr:
            r.prBodyOfficial === 'null' || r.prBodyOfficial === 'unavailable'
              ? null
              : r.prBodyOfficial,
        })),
        'pr'
      ),
    },
    cohort552: {
      mergeCount: cohortPrs.size,
      oldBareRuleOriginsWithHashInMergeText: bareOrigins.size,
      officialPrBody: {
        metric:
          'knownRepairConfirmedOrigins (fix-forward lower bound; not clean rate)',
        coverageComplete: prBodyLoad.coverageComplete,
        knownRepairConfirmedOrigins: prBodyLoad.coverageComplete
          ? cohortConfirmed.size
          : { atLeast: cohortConfirmed.size },
        knownRepairPossibleOrigins: prBodyLoad.coverageComplete
          ? [...cohortPossible].filter(pr => !cohortConfirmed.has(pr)).length
          : {
              atLeast: [...cohortPossible].filter(
                pr => !cohortConfirmed.has(pr)
              ).length,
            },
        fixForwardEvidenceUnavailableOrigins: cohortUnavailable.size,
        confirmedOriginPrs: [...cohortConfirmed].sort((a, b) => a - b),
        possibleOnlyOriginPrs: [...cohortPossible]
          .filter(pr => !cohortConfirmed.has(pr))
          .sort((a, b) => a - b),
        unavailableOriginPrs: [...cohortUnavailable].sort((a, b) => a - b),
        repairLinksIntoCohort: prLinks
          .filter(l => cohortPrs.has(l.originPr))
          .sort((a, b) => a.originPr - b.originPr),
      },
      mergeMessageOnly: {
        confirmedOrigins: new Set(
          msgLinks
            .filter(
              l => l.strength === 'confirmed' && cohortPrs.has(l.originPr)
            )
            .map(l => l.originPr)
        ).size,
        possibleOrigins: new Set(
          msgLinks
            .filter(l => l.strength === 'possible' && cohortPrs.has(l.originPr))
            .map(l => l.originPr)
        ).size,
      },
    },
    missedRepairOverlap: {
      measured: false,
      note: 'Every squash merge names (#pr) in the subject, so unnamed repairs are not detectable from git text alone. File/line overlap within 72h would be a weak proxy and is not automated here.',
    },
  };

  const outPath = resolve(
    root,
    'docs/metrics/.clean-merges-cohort-fix-forward-audit.json'
  );
  writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
  console.log(JSON.stringify(out, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});

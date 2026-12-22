/**
 * Replay of PR admission over a past window (JOV-17672 proof): the flat
 * open-PR cap (JOV-17524) against per-lane admission (lane-admission.mjs) on
 * the same PR timelines and merge-group CI runs.
 *
 * Cross-lane hold: the flat cap refused a PR whose own lane was inside its
 * lane budget, so other lanes' open PRs held it. Cross-lane casualty: a
 * merge-group run cancelled or failed because the group it was built on
 * (named by the base SHA in its gh-readonly-queue branch) failed for a PR in
 * a different lane; its delay runs until that PR's next merge-group run.
 */

import {
  isDraftAt,
  isOpenAt,
  laneHealth,
  openLaneAdmission,
  ownOutcomes,
  queueLaneAdmission,
} from './lane-admission.mjs';
import { capExemption } from './open-pr-cap.mjs';

const GROUP_BRANCH = /^gh-readonly-queue\/[^/]+\/pr-(\d+)-([0-9a-f]{40})$/;

/** REST workflow runs (merge_group CI) to { id, pr, baseSha, headSha, outcome, start, end }. */
export function parseGroupRuns(runs) {
  const out = [];
  for (const run of runs ?? []) {
    const match = GROUP_BRANCH.exec(run?.head_branch ?? '');
    const start = Date.parse(run?.created_at ?? '');
    if (!match || !Number.isFinite(start)) continue;
    out.push({
      id: run.id,
      pr: Number(match[1]),
      baseSha: match[2],
      headSha: run.head_sha,
      outcome: run.conclusion ?? 'pending',
      start,
      end: Date.parse(run.updated_at ?? '') || start,
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Runs knocked out by a failed group they were built on, with their lane pair and delay. */
export function groupCasualties(groupRuns, laneOf) {
  const byHead = new Map(groupRuns.map(run => [run.headSha, run]));
  const out = [];
  for (const run of groupRuns) {
    if (run.outcome !== 'cancelled' && run.outcome !== 'failure') continue;
    const parent = byHead.get(run.baseSha);
    if (!parent || parent.outcome !== 'failure' || parent.pr === run.pr)
      continue;
    const next = groupRuns.find(r => r.pr === run.pr && r.start > run.start);
    out.push({
      run: run.id,
      pr: run.pr,
      lane: laneOf(run.pr),
      culprit: parent.pr,
      culpritLane: laneOf(parent.pr),
      delayMinutes: ((next?.start ?? run.end) - run.start) / 60_000,
    });
  }
  return out;
}

function publications(pr, from, to) {
  const moments = [];
  const toggles = pr.events.filter(
    e => e.type === 'ready' || e.type === 'draft'
  );
  if (pr.createdAt !== null && toggles[0]?.type !== 'ready')
    moments.push(pr.createdAt);
  for (const e of toggles) if (e.type === 'ready') moments.push(e.at);
  return moments.filter(at => at >= from && at <= to);
}

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * @param {{ prs: any[]; subjects: Map<number, object>; groupRuns: any[]; from: number; to: number; flatCap?: number }} input
 *   prs: normalized PRs; subjects: number -> { title, labels, branch, author } for exemptions.
 */
export function replayAdmission({
  prs,
  subjects,
  groupRuns,
  from,
  to,
  flatCap = 20,
}) {
  const byNumber = new Map(prs.map(pr => [pr.number, pr]));
  const laneOf = n => byNumber.get(n)?.lane ?? 'shared';
  const healthAt = at => laneHealth(prs, { now: at });
  const open = {
    flatHolds: [],
    laneHolds: [],
    crossLaneHolds: [],
    admitted: 0,
  };
  for (const pr of prs)
    for (const at of publications(pr, from, to)) {
      const subject = subjects.get(pr.number) ?? {};
      if (capExemption(subject)) continue;
      const others = prs.filter(
        o => o.number !== pr.number && isOpenAt(o, at) && !isDraftAt(o, at)
      ).length;
      const health = healthAt(at);
      const lane = openLaneAdmission(
        { number: pr.number, lane: pr.lane },
        health
      );
      const row = {
        pr: pr.number,
        lane: pr.lane,
        at: new Date(at).toISOString(),
        flatCount: others,
        laneCount: lane.count,
        laneBudget: lane.cap,
      };
      if (others >= flatCap) {
        open.flatHolds.push(row);
        if (lane.allowed) open.crossLaneHolds.push(row);
      }
      if (!lane.allowed) open.laneHolds.push(row);
      else open.admitted += 1;
    }

  const queue = {
    entries: 0,
    held: [],
    preventedFailures: 0,
    delayedMerges: [],
    lostFromWindow: 0,
  };
  const held = new Set();
  for (const pr of prs)
    for (const event of pr.events) {
      if (event.type !== 'added' || event.at < from || event.at > to) continue;
      const subject = subjects.get(pr.number) ?? {};
      if (
        capExemption(subject) === 'security' ||
        capExemption(subject) === 'dependabot'
      )
        continue;
      queue.entries += 1;
      const health = healthAt(event.at - 1);
      const verdict = queueLaneAdmission(
        { number: pr.number, lane: pr.lane },
        health,
        pr
      );
      if (verdict.allowed) continue;
      const outcome =
        ownOutcomes(pr, { from: event.at, to: Infinity })[0] ?? null;
      const probe = health.lanes[pr.lane]?.queued.find(n => n !== pr.number);
      const probeDone = probe
        ? (byNumber
            .get(probe)
            ?.events.find(e => e.type === 'removed' && e.at > event.at)?.at ??
          to)
        : event.at;
      queue.held.push({
        pr: pr.number,
        lane: pr.lane,
        reason: verdict.reason,
        outcome: outcome ? (outcome.pass ? 'merged' : 'failed') : 'none',
      });
      if (outcome && !outcome.pass) {
        queue.preventedFailures += 1;
        held.add(pr.number);
      }
      if (outcome?.pass) {
        const delay = Math.max(0, probeDone - event.at) / 60_000;
        queue.delayedMerges.push({
          pr: pr.number,
          lane: pr.lane,
          delayMinutes: round(delay),
        });
        if (outcome.at + delay * 60_000 > to) queue.lostFromWindow += 1;
      }
    }

  const casualties = groupCasualties(
    groupRuns.filter(r => r.start >= from && r.start <= to),
    laneOf
  );
  const crossCasualties = casualties.filter(c => c.lane !== c.culpritLane);
  const avoided = crossCasualties.filter(c => held.has(c.culprit));
  const sum = rows => round(rows.reduce((n, r) => n + r.delayMinutes, 0) / 60);
  const merges = prs.filter(
    pr => pr.mergedAt !== null && pr.mergedAt >= from && pr.mergedAt <= to
  ).length;
  const ownAll = prs.flatMap(pr => ownOutcomes(pr, { from, to }));
  const pairs = {};
  for (const c of crossCasualties) {
    const key = `${c.culpritLane}->${c.lane}`;
    pairs[key] = round((pairs[key] ?? 0) + c.delayMinutes / 60);
  }
  const groupsDone = groupRuns.filter(
    r =>
      r.start >= from &&
      r.start <= to &&
      (r.outcome === 'success' || r.outcome === 'failure')
  );
  return {
    window: {
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
    },
    merges,
    mergeGroupRuns: {
      completed: groupsDone.length,
      passRate: groupsDone.length
        ? round(
            groupsDone.filter(r => r.outcome === 'success').length /
              groupsDone.length,
            3
          )
        : null,
      ownOutcomes: ownAll.length,
      ownPassRate: ownAll.length
        ? round(ownAll.filter(o => o.pass).length / ownAll.length, 3)
        : null,
    },
    openAdmission: {
      publications: open.admitted + open.laneHolds.length,
      flatCapHolds: open.flatHolds.length,
      flatCapCrossLaneHolds: open.crossLaneHolds.length,
      laneHolds: open.laneHolds.length,
      laneCrossLaneHolds: open.laneHolds.filter(r => r.laneCount < r.laneBudget)
        .length,
      flatHoldsByLane: countBy(open.flatHolds, 'lane'),
      laneHoldsByLane: countBy(open.laneHolds, 'lane'),
    },
    queueAdmission: {
      entries: queue.entries,
      held: queue.held.length,
      heldByLane: countBy(queue.held, 'lane'),
      preventedOwnFailures: queue.preventedFailures,
      delayedMerges: queue.delayedMerges.length,
      delayedMergeHours: round(
        queue.delayedMerges.reduce((n, r) => n + r.delayMinutes, 0) / 60
      ),
      mergesPushedPastWindow: queue.lostFromWindow,
    },
    crossLaneCasualties: {
      runs: crossCasualties.length,
      delayHours: sum(crossCasualties),
      byLanePair: pairs,
      avoidedRuns: avoided.length,
      avoidedDelayHours: sum(avoided),
    },
  };
}

function countBy(rows, key) {
  const out = {};
  for (const row of rows) out[row[key]] = (out[row[key]] ?? 0) + 1;
  return out;
}

import { chainStages } from './stage-events.mjs';

const JOV_ID = /\bjov-(\d+)\b/i;
const RED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'STARTUP_FAILURE']);
const PR_EVENTS = new Set(['pull_request', 'pull_request_target']);
const ms = at => Date.parse(at);
const earliest = list =>
  list.filter(Boolean).sort((a, b) => ms(a) - ms(b))[0] ?? null;
const latest = list =>
  list.filter(Boolean).sort((a, b) => ms(b) - ms(a))[0] ?? null;
const stamp = (stage, at, sourceReceipt) => ({ stage, at, sourceReceipt });
const isOutcomeReceipt = event =>
  event.entityType === 'shipping' && event.stage === 'outcome-receipt';
/** JOV-123 from the branch first (lanes branches carry it), then the title. */
export function linearIdFor(pr) {
  const match =
    String(pr?.headRefName ?? '').match(JOV_ID) ??
    String(pr?.title ?? '').match(JOV_ID);
  return match ? `JOV-${match[1]}` : null;
}
/** Same lane classifier as the SLO lead-time split. */
export function laneFor(pr) {
  const first = String(pr?.headRefName ?? '')
    .toLowerCase()
    .split('/')[0];
  if (first === 'devin-ai-integration') return 'devin';
  return ['devin', 'codex', 'claude', 'dependabot'].includes(first)
    ? first
    : (pr?.author ?? 'other');
}
// `shaMergedAt` wins over the head-commit time: a merge-group commit exists
// before the PR is merged. Generations whose commit time is unknown are skipped
// instead of poisoning the sort order with NaN.
export function releaseGenerations(
  controllers,
  shaMergedAt = new Map(),
  commitTimes = new Map()
) {
  const generations = [];
  for (const run of controllers?.production ?? []) {
    const jobs = run.jobs ?? [];
    const ok = name =>
      jobs.find(j => j.conclusion === 'SUCCESS' && name(j.name ?? ''));
    const promote = ok(n => n.endsWith('Promote to Production'));
    const verified = ok(n => n === 'Production Verified');
    if (!promote && !verified) continue;
    const headCommitAt =
      shaMergedAt.get(run.headSha) ??
      commitTimes.get(run.headSha) ??
      run.headCommitAt ??
      null;
    if (!Number.isFinite(ms(headCommitAt))) continue;
    generations.push({
      sha: run.headSha,
      headCommitAt,
      promoteStartedAt: promote?.startedAt ?? null,
      deployedAt: promote?.completedAt ?? null,
      verifiedAt: verified?.completedAt ?? null,
      runUrl: run.url,
    });
  }
  return generations.sort((a, b) => ms(a.headCommitAt) - ms(b.headCommitAt));
}
function firstGeneration(generations, mergedAt, field) {
  const mergedMs = ms(mergedAt);
  if (!Number.isFinite(mergedMs)) return null;
  const candidates = generations
    .filter(
      g =>
        g[field] &&
        Number.isFinite(ms(g.headCommitAt)) &&
        ms(g.headCommitAt) >= mergedMs &&
        ms(g[field]) >= mergedMs
    )
    .sort((a, b) => ms(a[field]) - ms(b[field]));
  return candidates[0] ?? null;
}
function feedStampsFor(feedStamps, keys) {
  return keys.flatMap(key => feedStamps.get(key) ?? []);
}
export function indexFeedEvents(events) {
  const out = new Map();
  for (const event of events ?? []) {
    // Outcome receipts retain their issue ID, duration and verdict independently
    // of PR timelines, including later PRs for a reworked issue.
    if (isOutcomeReceipt(event)) continue;
    const key = `${event.entityType}\u0000${event.entityId}`;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push({
      stage: event.stage,
      at: event.enteredAt,
      actor: event.actor,
      sourceReceipt: event.sourceReceipt,
    });
  }
  return out;
}
export function deriveShippingEvents(
  { prs, linearIssues = {}, generations = [], feed = new Map() },
  manifest
) {
  const mergedPrs = (prs ?? [])
    .filter(pr => pr?.mergedAt)
    .map(pr => ({
      pr,
      linearId: linearIdFor(pr),
      deployed: firstGeneration(generations, pr.mergedAt, 'deployedAt'),
      verified: firstGeneration(generations, pr.mergedAt, 'verifiedAt'),
    }));

  // Multi-PR / umbrella issue guard (JOV-16429): only the first merged PR on an
  // issue carries its original intake dwell, and only the latest verified PR
  // before a Linear `completed` transition carries `verified -> closed` lag.
  const firstPrByIssue = new Map();
  const closingByPr = new Map();
  const prsByIssue = new Map();
  for (const row of mergedPrs) {
    if (!row.linearId) continue;
    const list = prsByIssue.get(row.linearId) ?? [];
    list.push(row);
    prsByIssue.set(row.linearId, list);
  }
  for (const [linearId, rows] of prsByIssue) {
    const sortedByMerge = [...rows].sort(
      (a, b) => ms(a.pr.mergedAt) - ms(b.pr.mergedAt)
    );
    firstPrByIssue.set(linearId, sortedByMerge[0].pr.number);
    const issue = linearIssues[linearId];
    if (!issue) continue;
    const completions = (issue.history ?? [])
      .filter(h => h.toType === 'completed' && Number.isFinite(ms(h.at)))
      .map(h => h.at)
      .sort((a, b) => ms(a) - ms(b));
    let prevCompletionMs = -Infinity;
    for (const doneAt of completions) {
      const doneMs = ms(doneAt);
      const candidates = rows
        .filter(
          r =>
            r.verified?.verifiedAt &&
            ms(r.verified.verifiedAt) > prevCompletionMs &&
            ms(r.verified.verifiedAt) <= doneMs
        )
        .sort((a, b) => ms(b.verified.verifiedAt) - ms(a.verified.verifiedAt));
      if (candidates[0] && !closingByPr.has(candidates[0].pr.number)) {
        closingByPr.set(candidates[0].pr.number, doneAt);
      }
      prevCompletionMs = doneMs;
    }
  }

  const events = [];
  for (const { pr, linearId, deployed, verified } of mergedPrs) {
    const entityId = `${pr.repository}#${pr.number}`;
    const prUrl = `https://github.com/${pr.repository}/pull/${pr.number}`;
    // Truncation drops the newest events, so ready/queued would be invented.
    const timeline = pr.timelineTruncated ? [] : (pr.timeline ?? []);
    const before = type =>
      timeline
        .filter(e => e.type === type && ms(e.at) <= ms(pr.mergedAt))
        .map(e => e.at);
    const stamps = [
      stamp('pr-open', pr.createdAt, prUrl),
      stamp(
        'ready',
        latest(before('ready_for_review')) ??
          (pr.timelineTruncated ? null : pr.createdAt),
        prUrl
      ),
      stamp('queued', latest(before('added_to_merge_queue')), prUrl),
      stamp('merged', pr.mergedAt, prUrl),
    ];
    if (deployed)
      stamps.push(stamp('deployed', deployed.deployedAt, deployed.runUrl));
    if (verified)
      stamps.push(stamp('verified', verified.verifiedAt, verified.runUrl));
    const issue = linearId ? linearIssues[linearId] : null;
    const doneAt = closingByPr.get(pr.number) ?? null;
    if (issue && verified?.verifiedAt && doneAt) {
      stamps.push(
        stamp('closed', doneAt, `https://linear.app/jovie/issue/${linearId}`)
      );
    }
    if (issue?.createdAt && firstPrByIssue.get(linearId) === pr.number) {
      const url = `https://linear.app/jovie/issue/${linearId}`;
      const toType = type =>
        earliest(
          (issue.history ?? []).filter(h => h.toType === type).map(h => h.at)
        );
      stamps.push(
        stamp('issue', issue.createdAt, url),
        stamp(
          'eligible',
          toType('unstarted') ??
            (issue.initialType === 'unstarted' ? issue.createdAt : null),
          url
        ),
        stamp('admitted', issue.startedAt ?? toType('started'), url)
      );
    }
    stamps.push(
      ...feedStampsFor(feed, [
        `shipping\u0000${entityId}`,
        ...(linearId ? [`shipping\u0000${linearId}`] : []),
      ])
    );
    // Stages are observed independently; drop any that land after merge
    // except the post-merge ones so a re-labelled issue cannot invert order.
    const kept = stamps.filter(
      s =>
        s.at &&
        (['deployed', 'verified', 'closed'].includes(s.stage) ||
          ms(s.at) <= ms(pr.mergedAt))
    );
    events.push(
      ...chainStages('shipping', entityId, kept, manifest, {
        actor: laneFor(pr),
      })
    );
  }
  return events;
}
/** Red→green episodes on merged PRs, from commit check rollups. */
export function deriveRemediationEvents({ prs, feed = new Map() }, manifest) {
  const events = [];
  for (const pr of prs ?? []) {
    if (pr?.commitsTruncated) continue;
    const commits = [...(pr?.commits ?? [])].sort(
      (a, b) => ms(a.committedDate) - ms(b.committedDate)
    );
    const prUrl = `https://github.com/${pr.repository}/pull/${pr.number}`;
    let red = null;
    for (const commit of commits) {
      const suites = (commit.suites ?? []).filter(s => PR_EVENTS.has(s.event));
      const failing = suites.filter(s => RED.has(s.conclusion));
      if (!red && (RED.has(commit.rollup) || failing.length)) {
        red = {
          sha: commit.oid,
          at: earliest(failing.map(s => s.updatedAt)),
        };
        continue;
      }
      if (red && commit.rollup === 'SUCCESS') {
        const greenAt = latest(suites.map(s => s.updatedAt));
        if (!red.at || !greenAt) {
          red = null;
          continue;
        }
        const entityId = `${pr.repository}#${pr.number}@${String(red.sha).slice(0, 12)}`;
        const classified = pr.timelineTruncated
          ? null
          : earliest(
              (pr.timeline ?? [])
                .filter(
                  e =>
                    e.type === 'labeled' &&
                    String(e.label ?? '').startsWith('lane-fix-') &&
                    ms(e.at) >= ms(red.at) &&
                    ms(e.at) <= ms(greenAt)
                )
                .map(e => e.at)
            );
        const stamps = [
          stamp('red', red.at, prUrl),
          stamp('classified', classified, prUrl),
          stamp('green', greenAt, prUrl),
          ...feedStampsFor(feed, [`remediation\u0000${entityId}`]),
        ].filter(s => s.at && ms(s.at) >= ms(red.at));
        events.push(
          ...chainStages('remediation', entityId, stamps, manifest, {
            actor: laneFor(pr),
          }),
          // Writer vs repair split of the same red-to-green dwell. A truncated
          // timeline cannot prove "no repair label", so it stays unsplit.
          ...(pr.timelineTruncated
            ? []
            : chainStages(
                classified ? 'remediation-repair' : 'remediation-writer',
                entityId,
                stamps.filter(s => s.stage === 'red' || s.stage === 'green'),
                manifest,
                { actor: laneFor(pr) }
              ))
        );
        red = null;
      }
    }
  }
  return events;
}
/** One release entity per production generation that promoted or verified. */
export function deriveReleaseEvents({ controllers }, manifest) {
  const staging = new Map();
  for (const run of controllers?.staging ?? [])
    if (run.headSha && !staging.has(run.headSha)) staging.set(run.headSha, run);
  const events = [];
  for (const run of controllers?.production ?? []) {
    const jobs = run.jobs ?? [];
    const ok = name =>
      jobs.find(j => j.conclusion === 'SUCCESS' && name(j.name ?? ''));
    const promote = ok(n => n.endsWith('Promote to Production'));
    const verified = ok(n => n === 'Production Verified');
    if (!promote && !verified) continue;
    const stagingRun = staging.get(run.headSha);
    const canary = (stagingRun?.jobs ?? []).find(
      j => j.conclusion === 'SUCCESS' && /Canary Health Gate/.test(j.name ?? '')
    );
    const stamps = [
      stamp('staging', stagingRun?.createdAt ?? null, stagingRun?.url),
      stamp('canary', canary?.startedAt, stagingRun?.url),
      stamp('prod', promote?.startedAt, run.url),
      stamp('verified', verified?.completedAt, run.url),
    ].filter(s => s.at && s.sourceReceipt);
    events.push(
      ...chainStages(
        'release',
        `JovieInc/Jovie@${run.headSha}`,
        stamps,
        manifest,
        {
          actor: 'production-controller',
        }
      )
    );
  }
  return events;
}
/** LogYourBody iOS Release Loop runs → merge/testflight/review (+feed). */
export function deriveIosReleaseEvents({ lyb, feed = new Map() }, manifest) {
  const events = [];
  for (const run of lyb?.runs ?? []) {
    const jobs = run.jobs ?? [];
    const done = prefix =>
      jobs.find(
        j => j.conclusion === 'SUCCESS' && (j.name ?? '').startsWith(prefix)
      )?.completedAt ?? null;
    const testflight = done('Deploy to TestFlight');
    if (!testflight) continue;
    const entityId = `JovieInc/LogYourBody@${run.headSha}`;
    const stamps = [
      stamp('merge', run.createdAt, run.url),
      stamp('testflight', testflight, run.url),
      stamp('review', done('Deploy to App Store'), run.url),
      ...feedStampsFor(feed, [`ios-release\u0000${entityId}`]),
    ].filter(s => s.at);
    events.push(
      ...chainStages('ios-release', entityId, stamps, manifest, {
        actor: 'ios-release-loop',
      })
    );
  }
  return events;
}
export function deriveStageEvents(raw, manifest) {
  const feedEvents = Object.values(raw?.feeds ?? {}).flatMap(
    feed => feed?.events ?? []
  );
  const feed = indexFeedEvents(feedEvents);
  const shaMergedAt = new Map(
    (raw?.prs ?? [])
      .filter(pr => pr?.mergeCommitSha && pr.mergedAt)
      .map(pr => [pr.mergeCommitSha, pr.mergedAt])
  );
  const commitTimes = new Map(Object.entries(raw?.controllerCommitTimes ?? {}));
  const generations = releaseGenerations(
    raw?.controllers,
    shaMergedAt,
    commitTimes
  );
  const derived = new Set([
    'shipping',
    'remediation',
    'remediation-repair',
    'remediation-writer',
    'release',
    'ios-release',
  ]);
  return [
    ...deriveShippingEvents(
      { prs: raw?.prs, linearIssues: raw?.linearIssues, generations, feed },
      manifest
    ),
    ...deriveRemediationEvents({ prs: raw?.prs, feed }, manifest),
    ...deriveReleaseEvents({ controllers: raw?.controllers }, manifest),
    ...deriveIosReleaseEvents({ lyb: raw?.lyb, feed }, manifest),
    ...feedEvents.filter(
      event => !derived.has(event.entityType) || isOutcomeReceipt(event)
    ),
  ];
}

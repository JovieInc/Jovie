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
export function releaseGenerations(receipts) {
  const positions = new Map(
    (receipts?.firstParent ?? []).map((sha, i) => [sha, i])
  );
  const generations = new Map();
  for (const { promotion, verification } of receipts?.attempts ?? []) {
    if (
      !promotion ||
      !positions.has(promotion.sha) ||
      promotion.repository.toLowerCase() !== receipts.repository.toLowerCase()
    )
      continue;
    const { repository, sha, runId, attempt, deploymentId } = promotion;
    const id = `${repository}@${sha}/${runId}/${attempt}/${deploymentId}`;
    const exact =
      verification &&
      ['repository', 'sha', 'runId', 'attempt', 'deploymentId'].every(
        key => verification[key] === promotion[key]
      ) &&
      ms(verification.at) >= ms(promotion.at)
        ? verification
        : null;
    const prior = generations.get(id);
    if (prior && prior.deployedAt !== promotion.at) {
      generations.set(id, { conflict: true });
      continue;
    }
    if (prior?.verifiedAt && exact && prior.verifiedAt !== exact.at) {
      generations.set(id, { conflict: true });
      continue;
    }
    generations.set(id, {
      id,
      sha,
      repository,
      positions,
      deployedAt: promotion.at,
      deployedReceipt: promotion.receipt,
      verifiedAt: exact?.at ?? prior?.verifiedAt ?? null,
      verifiedReceipt: exact?.receipt ?? prior?.verifiedReceipt ?? null,
    });
  }
  return [...generations.values()].filter(g => !g.conflict);
}
export function firstGeneration(generations, pr, field) {
  const candidates = generations
    .filter(
      g =>
        g[field] &&
        g.repository.toLowerCase() === pr.repository?.toLowerCase() &&
        g.positions.get(g.sha) <= g.positions.get(pr.mergeCommitSha) &&
        ms(g[field]) >= ms(pr.mergedAt)
    )
    .sort((a, b) => ms(a[field]) - ms(b[field]));
  return candidates[0] ?? null;
}

export function deriveReleaseClocks(raw, now = Date.now()) {
  const receipts = raw?.releaseReceipts;
  const generations = releaseGenerations(receipts);
  const covered = new Map();
  const eligible = (raw?.prs ?? []).filter(pr => ms(pr.mergedAt) <= now);
  for (const pr of eligible)
    covered.set(pr.mergeCommitSha, {
      promoted:
        firstGeneration(generations, pr, 'deployedAt')?.deployedAt ?? null,
      verified:
        firstGeneration(generations, pr, 'verifiedAt')?.verifiedAt ?? null,
    });
  const positions = new Set(receipts?.firstParent ?? []);
  const complete = Boolean(
    receipts?.firstParent?.length &&
      raw.sources?.['github-production-receipts']?.ok &&
      raw.sources?.['github-pr-merge-coverage']?.ok &&
      eligible.every(pr => positions.has(pr.mergeCommitSha))
  );
  const open = eligible.filter(pr => !covered.get(pr.mergeCommitSha)?.verified);
  const oldest = earliest(open.map(pr => pr.mergedAt));
  return {
    covered,
    clocks: {
      state: complete ? 'observed' : 'unknown',
      windowDays: raw?.windowDays ?? null,
      promotedAt: latest(generations.map(g => g.deployedAt)),
      verifiedAt: latest(generations.map(g => g.verifiedAt)),
      oldestUnverifiedEligibleAgeSeconds:
        complete && oldest ? Math.floor((now - ms(oldest)) / 1000) : null,
      unverifiedEligibleCount: complete ? open.length : null,
    },
  };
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
  const events = [];
  for (const pr of prs ?? []) {
    if (!pr?.mergedAt) continue;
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
    const deployed = firstGeneration(generations, pr, 'deployedAt');
    if (deployed)
      stamps.push(
        stamp('deployed', deployed.deployedAt, deployed.deployedReceipt)
      );
    const verified = firstGeneration(generations, pr, 'verifiedAt');
    if (verified)
      stamps.push(
        stamp('verified', verified.verifiedAt, verified.verifiedReceipt)
      );
    const linearId = linearIdFor(pr);
    const issue = linearId ? linearIssues[linearId] : null;
    // closed: the Linear issue reached Done after production verification, so
    // verified -> closed measures closure lag and a verified-but-open issue
    // shows as an open verified stage.
    if (issue && verified?.verifiedAt) {
      const doneAt = earliest(
        (issue.history ?? [])
          .filter(
            h => h.toType === 'completed' && ms(h.at) >= ms(verified.verifiedAt)
          )
          .map(h => h.at)
      );
      if (doneAt)
        stamps.push(
          stamp('closed', doneAt, `https://linear.app/jovie/issue/${linearId}`)
        );
    }
    if (issue?.createdAt) {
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
      ]).filter(s => !['deployed', 'verified', 'closed'].includes(s.stage))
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
export function deriveReleaseEvents({ controllers, generations }, manifest) {
  const staging = new Map();
  for (const run of controllers?.staging ?? [])
    if (run.headSha && !staging.has(run.headSha)) staging.set(run.headSha, run);
  const events = [];
  for (const generation of generations ?? []) {
    const stagingRun = staging.get(generation.sha);
    const canary = (stagingRun?.jobs ?? []).find(
      j => j.conclusion === 'SUCCESS' && /Canary Health Gate/.test(j.name ?? '')
    );
    const stamps = [
      stamp('staging', stagingRun?.createdAt ?? null, stagingRun?.url),
      stamp('canary', canary?.startedAt, stagingRun?.url),
      stamp('prod', generation.deployedAt, generation.deployedReceipt),
      stamp('verified', generation.verifiedAt, generation.verifiedReceipt),
    ].filter(s => s.at && s.sourceReceipt);
    events.push(
      ...chainStages('release', generation.id, stamps, manifest, {
        actor: 'production-controller',
      })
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
  const generations = releaseGenerations(raw?.releaseReceipts);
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
    ...deriveReleaseEvents(
      { controllers: raw?.controllers, generations },
      manifest
    ),
    ...deriveIosReleaseEvents({ lyb: raw?.lyb, feed }, manifest),
    ...feedEvents.filter(
      event => !derived.has(event.entityType) || isOutcomeReceipt(event)
    ),
  ];
}

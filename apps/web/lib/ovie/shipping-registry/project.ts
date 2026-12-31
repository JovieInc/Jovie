/**
 * One Shipping read over the factory ratchet registry and the live sources
 * that registry already names. Missing measurements stay unknown, never zero.
 */

import registry from '../../../../../docs/metrics/factory-ratchets-latest.json';
import { projectCleanMerges } from './clean-merges';
import {
  countText,
  field,
  finite,
  isoFromEpoch,
  record,
  type ShippingRegistryView,
  type ShippingSection,
  sectionState,
  text,
} from './fields';

export type {
  ShippingField,
  ShippingRegistryView,
  ShippingSection,
} from './fields';

export const LANES_GIST_URL =
  'https://gist.githubusercontent.com/itstimwhite/07ec460956451da7632fe852934f21c5/raw/lanes-status.json';
export const LIVE_VERSION_URL = 'https://jov.ie/api/version';
export const MAIN_COMMIT_URL =
  'https://api.github.com/repos/JovieInc/Jovie/commits/main';

const LANES_STALE_MS = 10 * 60_000;
const SLO_STALE_MS = 30 * 60 * 60_000;

function namedMetric(id: string) {
  return registry.namedMetrics.find(entry => entry.id === id) ?? null;
}

export function projectShippingRegistry(input: {
  readonly nowIso: string;
  readonly lanes: unknown;
  readonly lanesReadAt: string | null;
  readonly liveBuildId: string | null;
  readonly liveReadAt: string | null;
  readonly mainSha: string | null;
  readonly mainReadAt: string | null;
  readonly cleanMergesReport: unknown;
  readonly cleanMergesLanded: boolean;
  readonly cleanMergesReadFailed?: boolean;
}): ShippingRegistryView {
  const nowMs = Date.parse(input.nowIso);
  const lanes = record(input.lanes);
  const lanesAt = text(lanes?.at);
  const slo = record(lanes?.slo);
  const sloAt = text(slo?.at);
  const freshness = record(slo?.freshness);
  const collection = record(freshness?.collection);
  const throughput = record(slo?.throughput);
  const mergeWindow = record(lanes?.mergeThroughput);
  const gate = record(slo?.ciGateTiming);
  const cohorts = record(gate?.cohorts);
  const prGate = record(cohorts?.pull_request);
  const mqGate = record(cohorts?.merge_group);
  const prs = record(lanes?.prs);
  const ownership = record(lanes?.ownership);
  const stages = record(slo?.stages);
  const endToEnd = record(stages?.endToEnd7d);
  const prOpen = record(endToEnd?.['shipping:pr-open->merged']);

  const hourRate = countText(mergeWindow?.mergedPerHour);
  const hourAt = isoFromEpoch(mergeWindow?.observedAt) ?? lanesAt;
  const dayRate = finite(throughput?.mergesPerDay);
  const weekRate =
    dayRate === null
      ? null
      : (Math.round((dayRate / 24) * 1000) / 1000).toString();
  const registryWeek = namedMetric('merges-per-hour-7d');
  const sloPartial = collection?.status === 'partial';

  const merges = [
    field(
      {
        id: 'merges-per-hour-1h',
        label: 'Merges/h, last hour',
        value: hourRate,
        source: 'lanes gist mergeThroughput.mergedPerHour',
        sourceAt: hourAt,
        window: 'trailing 1 hour',
        reason:
          hourRate === null ? 'Last-hour merge window was not published' : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
    field(
      {
        id: 'merges-per-hour-7d',
        label: 'Merges/h, 7-day average',
        value: weekRate,
        source: 'lanes gist slo.throughput.mergesPerDay / 24',
        sourceAt: sloAt,
        window: 'trailing 7 days, shown per hour',
        reason:
          weekRate === null
            ? '7-day merge rate was not published'
            : `Registry ${registryWeek?.id ?? 'merges-per-hour-7d'} current ${registryWeek?.current ?? 'unknown'}, last updated ${registryWeek?.lastUpdated ?? 'unknown'}`,
        staleAfterMs: SLO_STALE_MS,
        forceStale: sloPartial,
      },
      nowMs
    ),
  ];

  const proxy = field(
    {
      id: 'first-try-queue-proxy',
      label: 'First-try queue proxy',
      value: null,
      source: 'JovieInc/Jovie#30297',
      sourceAt: null,
      window: null,
      reason:
        'Proxy only. #30297 counts a merge that entered the queue once. That count is not on a live Shipping source yet.',
      staleAfterMs: LANES_STALE_MS,
    },
    nowMs
  );

  const clean = projectCleanMerges({
    report: input.cleanMergesReport,
    landed: input.cleanMergesLanded,
    readFailed: input.cleanMergesReadFailed === true,
    nowMs,
  });

  const prFailures = finite(record(prGate?.outcomes)?.failure);
  const mqFailures = finite(record(mqGate?.outcomes)?.failure);
  const gateAt = text(gate?.collectedAt) ?? sloAt;
  const gates = [
    field(
      {
        id: 'gate-failures-pr',
        label: 'PR gate failures',
        value: prFailures === null ? null : String(prFailures),
        source:
          'lanes gist slo.ciGateTiming.cohorts.pull_request.outcomes.failure',
        sourceAt: gateAt,
        window: 'sampled gate runs in the SLO collect',
        reason:
          prFailures === null
            ? 'PR gate failure count was not published'
            : sloPartial
              ? 'SLO collect is partial; queue-ejection-ledger unavailable'
              : null,
        staleAfterMs: SLO_STALE_MS,
        forceStale: sloPartial,
      },
      nowMs
    ),
    field(
      {
        id: 'gate-failures-merge-group',
        label: 'Merge-group gate failures',
        value: mqFailures === null ? null : String(mqFailures),
        source:
          'lanes gist slo.ciGateTiming.cohorts.merge_group.outcomes.failure',
        sourceAt: gateAt,
        window: 'sampled gate runs in the SLO collect',
        reason:
          mqFailures === null
            ? 'Merge-group failure count was not published'
            : null,
        staleAfterMs: SLO_STALE_MS,
        forceStale: sloPartial,
      },
      nowMs
    ),
  ];

  const prP50 = finite(prGate?.p50);
  const mqP50 = finite(mqGate?.p50);
  const ci = [
    field(
      {
        id: 'ci-p50-pr',
        label: 'CI p50, pull request',
        value: prP50 === null ? null : `${prP50}s`,
        source: 'lanes gist slo.ciGateTiming.cohorts.pull_request.p50',
        sourceAt: gateAt,
        window: 'SLO collect',
        reason: prP50 === null ? 'Pull-request CI p50 is unmeasured' : null,
        staleAfterMs: SLO_STALE_MS,
        forceStale: sloPartial,
      },
      nowMs
    ),
    field(
      {
        id: 'ci-p50-merge-group',
        label: 'CI p50, merge group',
        value: mqP50 === null ? null : `${mqP50}s`,
        source: 'lanes gist slo.ciGateTiming.cohorts.merge_group.p50',
        sourceAt: gateAt,
        window: 'SLO collect',
        reason: mqP50 === null ? 'Merge-group CI p50 is unmeasured' : null,
        staleAfterMs: SLO_STALE_MS,
        forceStale: sloPartial,
      },
      nowMs
    ),
  ];

  const ownerless = countText(ownership?.ownerless);
  const ownersAt = isoFromEpoch(ownership?.at) ?? lanesAt;
  const owners = [
    field(
      {
        id: 'ownerless',
        label: 'Ownerless started issues',
        value: ownerless,
        source: 'lanes gist ownership.ownerless',
        sourceAt: ownersAt,
        window: null,
        reason: ownerless === null ? 'Ownership block was not published' : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
  ];

  const openPrs = countText(prs?.open);
  const staleDrafts =
    finite(prs?.staleOtherDrafts) === null &&
    finite(prs?.staleAgentDrafts) === null
      ? null
      : String(
          (finite(prs?.staleOtherDrafts) ?? 0) +
            (finite(prs?.staleAgentDrafts) ?? 0)
        );
  const pulls = [
    field(
      {
        id: 'open-prs',
        label: 'Open pull requests',
        value: openPrs,
        source: 'lanes gist prs.open',
        sourceAt: lanesAt,
        window: null,
        reason: openPrs === null ? 'Open PR count was not published' : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
    field(
      {
        id: 'stale-drafts',
        label: 'Stale drafts',
        value: staleDrafts,
        source: 'lanes gist prs.staleOtherDrafts + prs.staleAgentDrafts',
        sourceAt: lanesAt,
        window: null,
        reason:
          staleDrafts === null ? 'Stale draft counts were not published' : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
    field(
      {
        id: 'red-prs',
        label: 'Red pull requests',
        value: countText(prs?.red),
        source: 'lanes gist prs.red',
        sourceAt: lanesAt,
        window: null,
        reason:
          countText(prs?.red) === null
            ? 'Red PR count was not published'
            : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
  ];

  const oldest = Array.isArray(lanes?.oldest_prs) ? lanes.oldest_prs : [];
  const firstBlocker = record(oldest[0]);
  const blockerValue = firstBlocker
    ? `#${String(firstBlocker.pr)} ${text(firstBlocker.reason) ?? 'held'}`
    : null;
  const blockers = [
    field(
      {
        id: 'oldest-blocker',
        label: 'Oldest held pull request',
        value: blockerValue,
        source: 'lanes gist oldest_prs[0]',
        sourceAt: lanesAt,
        window: null,
        reason:
          blockerValue === null ? 'No held-PR sample was published' : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
    field(
      {
        id: 'pipeline-pr-open-merged-p50',
        label: 'PR open to merged p50',
        value:
          finite(prOpen?.p50) === null
            ? null
            : `${Math.round(finite(prOpen?.p50) ?? 0)}s`,
        source: 'lanes gist slo.stages.endToEnd7d shipping:pr-open->merged',
        sourceAt: text(stages?.at) ?? sloAt,
        window: 'trailing 7 days',
        reason:
          finite(prOpen?.p50) === null
            ? 'Pipeline span p50 is unmeasured'
            : null,
        staleAfterMs: SLO_STALE_MS,
        forceStale: sloPartial,
      },
      nowMs
    ),
  ];

  const builds = [
    field(
      {
        id: 'live-build',
        label: 'Live build',
        value: input.liveBuildId,
        source: LIVE_VERSION_URL,
        sourceAt: input.liveReadAt,
        window: null,
        reason: input.liveBuildId === null ? 'Live version read failed' : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
    field(
      {
        id: 'intended-build',
        label: 'Intended build, main',
        value: input.mainSha,
        source: MAIN_COMMIT_URL,
        sourceAt: input.mainReadAt,
        window: null,
        reason: input.mainSha === null ? 'GitHub main read failed' : null,
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
  ];

  const failures = [
    field(
      {
        id: 'factory-failure-events',
        label: 'Factory failure events',
        value: null,
        source: 'JOV-18500 / JovieInc/Jovie#30304',
        sourceAt: null,
        window: null,
        reason:
          'Failure events stay with their owner. No landed event feed is readable yet.',
        staleAfterMs: LANES_STALE_MS,
      },
      nowMs
    ),
  ];

  const sections: ShippingSection[] = [
    {
      id: 'merges',
      title: 'Merges',
      source: 'lanes gist',
      sourceAt: lanesAt,
      state: sectionState(merges),
      fields: merges,
    },
    {
      id: 'clean',
      title: 'Clean merges',
      source: 'docs/metrics/clean-merges-latest.json on main',
      sourceAt: clean.sourceAt,
      state: 'unknown',
      fields: [proxy, ...clean.fields],
    },
    {
      id: 'gates',
      title: 'Gate failures',
      source: 'lanes gist slo.ciGateTiming',
      sourceAt: gateAt,
      state: sectionState(gates),
      fields: gates,
    },
    {
      id: 'ci',
      title: 'CI p50',
      source: 'lanes gist slo.ciGateTiming',
      sourceAt: gateAt,
      state: sectionState(ci),
      fields: ci,
    },
    {
      id: 'owners',
      title: 'Work owners',
      source: 'lanes gist ownership',
      sourceAt: ownersAt,
      state: sectionState(owners),
      fields: owners,
    },
    {
      id: 'prs',
      title: 'Pull requests',
      source: 'lanes gist prs',
      sourceAt: lanesAt,
      state: sectionState(pulls),
      fields: pulls,
    },
    {
      id: 'blockers',
      title: 'Blockers and pipeline',
      source: 'lanes gist',
      sourceAt: lanesAt,
      state: sectionState(blockers),
      fields: blockers,
    },
    {
      id: 'builds',
      title: 'Live and intended builds',
      source: 'jov.ie/api/version and GitHub main',
      sourceAt: input.liveReadAt,
      state: sectionState(builds),
      fields: builds,
    },
    {
      id: 'failures',
      title: 'Failure events',
      source: 'JOV-18500',
      sourceAt: null,
      state: 'unknown',
      fields: failures,
    },
  ];

  return {
    schema: 'jovie.shipping-registry/v1',
    fetchedAt: input.nowIso,
    registryPath: registry.registryPath,
    registryEmittedAt: registry.emittedAt,
    sections,
  };
}

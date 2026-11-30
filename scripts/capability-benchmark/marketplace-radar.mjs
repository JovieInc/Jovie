import { routeEvidence } from '../idea-radar/idea-radar.mjs';
import {
  digestCanonicalJson,
  requireIsoTimestamp,
  requireString,
} from '../summer-commissioning/receipt-trust.mjs';
import {
  CAPABILITY_EVENT_SCHEMA,
  capabilityEventFromEvidence,
  RECONCILIATION_SCHEMA,
} from './capability-reconciliation.mjs';

function text(value, field) {
  return requireString(value, field).trim();
}

const MARKETPLACE_DIMENSIONS =
  'policy protocol distribution monetization ranking review ux'.split(' ');
const MARKETPLACE_CLASSES = [
  'marketplace-or-distribution',
  'protocol-or-platform',
  'policy-terms-security-or-privacy',
  'pricing-credit-or-quota',
];

/**
 * Project reviewed marketplace evidence through canonical intake. Profile and
 * binding snapshots come from their existing owners. This receipt grants no
 * authority to publish, run an experiment, or mutate Linear.
 */
export function marketplaceEventFromEvidence(evidence, change) {
  if (!MARKETPLACE_CLASSES.includes(change.class))
    throw new Error('unsupported marketplace event class');
  const event = capabilityEventFromEvidence(evidence, change);
  const url = new URL(text(evidence.provenance?.sourceUrl, 'sourceUrl'));
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error('marketplace evidence requires a public HTTPS source');
  requireIsoTimestamp(event.observedAt, 'observedAt');
  const finding = {
    channelId: text(change.channelId, 'channelId'),
    class: event.class,
    summary: text(change.summary, 'summary'),
    sourceUrl: url.href,
    publishedAt: requireIsoTimestamp(change.publishedAt, 'publishedAt'),
    sourceRevision: text(change.sourceRevision, 'sourceRevision'),
    changes: Object.fromEntries(
      Object.entries(change.changes ?? {}).map(([dimension, requirement]) => {
        if (!MARKETPLACE_DIMENSIONS.includes(dimension))
          throw new Error(`unrecognized marketplace dimension: ${dimension}`);
        return [dimension, text(requirement, dimension)];
      })
    ),
    experiment: change.experiment ?? null,
    tactic: change.tactic ?? null,
    economics: change.economics ?? null,
    decision: change.decision ?? null,
    missedEventEvidence: change.missedEventEvidence ?? null,
  };
  if (Date.parse(finding.publishedAt) > Date.parse(event.observedAt))
    throw new Error('marketplace publication must precede observation');
  if (change.recovery === true)
    text(finding.missedEventEvidence, 'missed-event evidence');
  return { ...event, marketplace: finding };
}

/** Build an owner handoff against the current profile snapshot and prior receipts. */
export function planMarketplaceReconciliation({
  event,
  profile,
  bindings,
  priorReceipts = [],
}) {
  if (event?.schema !== CAPABILITY_EVENT_SCHEMA || !event.marketplace)
    throw new Error('invalid marketplace capability event');
  const finding = event.marketplace;
  if (profile?.channelId !== finding.channelId)
    throw new Error('profile does not match marketplace event channel');

  const reconciliationDigest = digestCanonicalJson({
    event: event.id,
    channel: finding.channelId,
    changes: Object.entries(finding.changes).sort(),
  });
  const common = {
    schema: RECONCILIATION_SCHEMA,
    eventId: event.id,
    eventDigest: reconciliationDigest,
    evidenceId: event.evidenceId,
    observedAt: event.observedAt,
    actions: [],
    linearReadyUpdates: [],
    capabilityIds: event.capabilityIds,
  };
  if (
    priorReceipts.some(receipt => receipt.eventDigest === reconciliationDigest)
  )
    return {
      ...common,
      status: 'unchanged',
      finding: null,
      revisedProfile: null,
      route: null,
      certificationActions: [],
    };

  const currentDimensions = profile.dimensions ?? {};
  const dimensions = { ...currentDimensions };
  const changed = [];
  for (const [dimension, value] of Object.entries(finding.changes).sort()) {
    const requirement = text(value, dimension);
    const inputDigest = digestCanonicalJson(requirement);
    const previous = currentDimensions[dimension];
    if (
      inputDigest === previous?.inputDigest ||
      (previous?.publishedAt &&
        Date.parse(finding.publishedAt) < Date.parse(previous.publishedAt))
    )
      continue;
    dimensions[dimension] = {
      requirement,
      inputDigest,
      evidenceId: event.evidenceId,
      sourceRevision: finding.sourceRevision,
      publishedAt: finding.publishedAt,
    };
    changed.push(dimension);
  }
  const revisedProfile = changed.length
    ? {
        ...profile,
        dimensions,
        revisionDigest: digestCanonicalJson({
          channel: profile.channelId,
          inputs: Object.entries(dimensions)
            .sort()
            .map(([dimension, input]) => [dimension, input.inputDigest]),
        }),
      }
    : null;
  const certificationActions = revisedProfile
    ? bindings
        .filter(binding => binding.channelId === profile.channelId)
        .flatMap(binding => {
          const knownImpact = Array.isArray(binding.requiredDimensions);
          const staleDimensions = knownImpact
            ? changed.filter(dimension =>
                binding.requiredDimensions.includes(dimension)
              )
            : [];
          if (!staleDimensions.length && knownImpact) return [];
          return [
            {
              capabilityId: binding.capabilityId,
              channelId: binding.channelId,
              owner: binding.owner,
              status: knownImpact ? 'recertify' : 'classify-impact',
              publication: 'blocked',
              staleDimensions,
              profileRevisionDigest: revisedProfile.revisionDigest,
            },
          ];
        })
    : [];
  return {
    ...common,
    status: 'ready',
    finding,
    revisedProfile,
    priorProfileRevisionDigest: profile.revisionDigest ?? null,
    certificationActions,
    route: routeEvidence(
      { id: event.evidenceId },
      {
        founderJudgment: Boolean(finding.decision),
        executableNextAction: Boolean(finding.experiment),
      }
    ),
  };
}

/** Summarize existing receipts in a trailing seven-day window without fetching. */
export function summarizeMarketplaceWeek(receipts, asOf) {
  const end = Date.parse(requireIsoTimestamp(asOf, 'asOf'));
  const start = end - 7 * 24 * 60 * 60 * 1000;
  const material = receipts.filter(receipt => {
    const observed = Date.parse(receipt.observedAt);
    return (
      receipt.status === 'ready' &&
      receipt.finding &&
      observed > start &&
      observed <= end &&
      (receipt.revisedProfile ||
        receipt.finding.experiment ||
        receipt.finding.decision)
    );
  });
  const ordered = material.sort(
    (a, b) =>
      a.observedAt.localeCompare(b.observedAt) ||
      a.eventId.localeCompare(b.eventId)
  );
  return [
    ...new Map(ordered.map(receipt => [receipt.eventDigest, receipt])).values(),
  ]
    .sort((a, b) => b.observedAt.localeCompare(a.observedAt))
    .slice(0, 5)
    .map(({ finding, evidenceId, certificationActions }) => ({
      evidenceId,
      summary: finding.summary,
      sourceUrl: finding.sourceUrl,
      publishedAt: finding.publishedAt,
      class: finding.class,
      channelId: finding.channelId,
      economics: finding.economics,
      tactic: finding.tactic,
      experiment: finding.experiment,
      decision: finding.decision,
      certificationActions,
    }));
}

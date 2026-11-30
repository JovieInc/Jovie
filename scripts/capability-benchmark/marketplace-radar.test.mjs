import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeObservation } from '../idea-radar/idea-radar.mjs';
import * as reconciliation from './marketplace-radar.mjs';

const papPublication = normalizeObservation({
  sourceUrl: 'https://sierra.ai/blog/poppy',
  sourceType: 'first-party-release',
  sourceItemId: 'sierra-pap-draft-0.1',
  observedAt: '2026-10-15T00:00:00.000Z',
  accessConstraints: 'public',
  problemOpportunity: 'PAP has moved from announcement to a published draft.',
  affectedUser: 'Artists using external agents',
  affectedCapability: 'workspace.create_draft',
  freshness: 'reviewed 2026-10-15',
  engagementQuality: 0,
  evidenceQuality: 'first-party draft publication',
  initialDemandEvidence: 'unknown',
  uncertainty: 'No independently verified compatible client or Jovie run.',
  cheapestValidationAction:
    'Compare discovery and identity requirements to the existing journey canary.',
  capacityClass: 'existing assessment',
  revenuePathConflict: 'unknown',
});
const papFinding = {
  provider: 'Sierra',
  externalChangeId:
    'sierra.personal-agent-protocol.draft-publication.2026-10-09',
  class: 'protocol-or-platform',
  capabilityIds: ['workspace.create_draft'],
  channelId: 'pap',
  summary: 'Sierra published the official Personal Agent Protocol draft 0.1.',
  publishedAt: '2026-10-09T00:00:00.000Z',
  sourceRevision:
    'https://github.com/personal-agent-protocol/personal-agent-protocol/blob/f766ef8bdc249c66b2a42671ea9e7d53c3555665/content/spec.mdx',
  changes: {
    protocol:
      'Draft 0.1 specifies /.well-known/poppy.json discovery and session binding.',
  },
  experiment:
    'Compare draft discovery and session requirements to the existing external-agent canary.',
  economics: {
    enterprise:
      'Discovery and delegated identity merit an assessment; acquisition is unmeasured.',
    consumer: 'A draft alone supplies no evidence of consumer reach.',
  },
};

test('PAP draft publication revises the profile and scopes recertification', () => {
  const policy = {
    inputDigest: 'existing-policy',
    evidenceId: 'policy-evidence',
  };
  const marketplaceProfile = {
    channelId: 'pap',
    dimensions: {
      protocol: {
        requirement: 'Announcement only',
        inputDigest: 'announcement',
      },
      policy,
    },
  };
  const marketplaceBindings = [
    {
      channelId: 'pap',
      capabilityId: 'workspace.create_draft',
      owner: 'JOV-7960',
      requiredDimensions: ['protocol'],
    },
    {
      channelId: 'pap',
      capabilityId: 'policy-only',
      owner: 'policy',
      requiredDimensions: ['policy'],
    },
    {
      channelId: 'mcp',
      capabilityId: 'workspace.create_draft',
      owner: 'agent-os',
      requiredDimensions: ['protocol'],
    },
    { channelId: 'pap', capabilityId: 'unclassified', owner: 'JOV-7960' },
  ];
  const options = {
    event: reconciliation.marketplaceEventFromEvidence(
      papPublication,
      papFinding
    ),
    profile: marketplaceProfile,
    bindings: marketplaceBindings,
  };
  const receipt = reconciliation.planMarketplaceReconciliation(options);
  assert.equal(receipt.evidenceId, papPublication.stableIdentity);
  assert.equal(receipt.finding.sourceUrl, papPublication.provenance.sourceUrl);
  assert.equal(
    receipt.revisedProfile.dimensions.protocol.sourceRevision,
    papFinding.sourceRevision
  );
  assert.equal(receipt.revisedProfile.dimensions.policy, policy);
  assert.deepEqual(
    receipt.certificationActions.map(action => [
      action.capabilityId,
      action.status,
      action.staleDimensions,
      action.publication,
    ]),
    [
      ['workspace.create_draft', 'recertify', ['protocol'], 'blocked'],
      ['unclassified', 'classify-impact', [], 'blocked'],
    ]
  );
  assert.deepEqual(receipt.actions, []);
  assert.equal(receipt.route.destination, 'linear');

  const replay = reconciliation.planMarketplaceReconciliation({
    ...options,
    event: reconciliation.marketplaceEventFromEvidence(
      { ...papPublication, stableIdentity: 'evidence:second-source' },
      papFinding
    ),
    priorReceipts: [receipt],
  });
  assert.equal(replay.status, 'unchanged');

  const ledgerOnly = reconciliation.planMarketplaceReconciliation({
    ...options,
    profile: receipt.revisedProfile,
    event: reconciliation.marketplaceEventFromEvidence(papPublication, {
      ...papFinding,
      externalChangeId: 'pap-draft-unchanged-restatement',
      experiment: null,
    }),
  });
  assert.equal(ledgerOnly.revisedProfile, null);
  assert.deepEqual(ledgerOnly.certificationActions, []);
  assert.equal(ledgerOnly.route.destination, 'canonical-evidence-lifecycle');

  const lateAnnouncement = reconciliation.planMarketplaceReconciliation({
    ...options,
    profile: receipt.revisedProfile,
    event: reconciliation.marketplaceEventFromEvidence(papPublication, {
      ...papFinding,
      externalChangeId: 'pap-announcement',
      publishedAt: '2026-10-06T00:00:00.000Z',
      changes: { protocol: 'Announcement only' },
      experiment: null,
    }),
  });
  assert.equal(lateAnnouncement.revisedProfile, null);
  assert.deepEqual(lateAnnouncement.certificationActions, []);

  const weekly = reconciliation.summarizeMarketplaceWeek(
    [receipt, replay, ledgerOnly, receipt],
    '2026-10-18T00:00:00.000Z'
  );
  assert.equal(weekly.length, 1);
  assert.equal(weekly[0].experiment, papFinding.experiment);
  assert.equal(
    reconciliation.summarizeMarketplaceWeek(
      [receipt],
      '2026-10-23T00:00:00.000Z'
    ).length,
    0
  );
});

test('marketplace recovery requires evidence of a missed event', () => {
  assert.throws(
    () =>
      reconciliation.marketplaceEventFromEvidence(papPublication, {
        ...papFinding,
        recovery: true,
      }),
    /missed-event evidence/
  );
  assert.equal(
    reconciliation.marketplaceEventFromEvidence(papPublication, {
      ...papFinding,
      recovery: true,
      missedEventEvidence:
        'The existing intake receipt is absent for the draft publication.',
    }).marketplace.missedEventEvidence,
    'The existing intake receipt is absent for the draft publication.'
  );
});

import { assert, describe, expect, it } from 'vitest';
import {
  buildCapabilityCandidate,
  CAPABILITY_CANDIDATE_ADAPTER_REVISION,
  type CapabilityCandidateTarget,
} from './capability-candidate';
import {
  type CapabilityChannelProfile,
  compileCapabilityChannels,
  compileCapabilityCompatibility,
} from './capability-compatibility';
import {
  digestCapabilityContract,
  resolveCapabilityContract,
} from './capability-contract';
import { canonicalJson, sha256 } from './hash';

const at = new Date('2026-12-04T12:00:00Z');
function verified<T>(value: T) {
  return {
    state: 'verified',
    evidenceDigest: 'a'.repeat(64),
    effectiveAt: '2026-12-01T00:00:00Z',
    expiresAt: '2027-01-01T00:00:00Z',
    value,
  } as const;
}

const read = resolveCapabilityContract('public-music-identity');
const release = resolveCapabilityContract('release-launch');
if (!read || !release) throw new Error('Missing canonical proof capabilities');
const profile = {
  id: 'review-fixture',
  revision: 1,
  protocol: 'mcp',
  packagingAdapterRevision: CAPABILITY_CANDIDATE_ADAPTER_REVISION,
  policies: {
    effects: verified(['read'] as const),
    confirmations: verified(['none'] as const),
    requirements: verified([]),
    dataClasses: verified(read.declaration.dataClasses),
    transport: verified('mcp' as const),
    schemaDialect: verified('draft-7' as const),
    results: verified({ native: ['structured_json'], losslessJsonText: false }),
    assurance: verified(['channel']),
  },
} satisfies CapabilityChannelProfile;

const target: CapabilityCandidateTarget = {
  runtimeRepository: 'JovieInc/Jovie',
  runtimeCommitSha: '1'.repeat(40),
  deploymentId: 'dpl_test',
  runtimeEnvironment: 'staging',
  targetProviderAccount: 'fixture-account',
  targetProviderOrganization: 'fixture-org',
  targetProviderEnvironment: 'test',
  allowedOperation: 'submit',
  policyEpoch: 1,
};

describe('channel compatibility for canonical capabilities', () => {
  it('resolves the public music tool and lists its required qualification', () => {
    const result = compileCapabilityCompatibility(read, profile, at);
    expect(result).toMatchObject({
      status: 'certification_required',
      capabilityId: 'public-music-identity',
      transport: {
        channel: 'mcp',
        target: '/api/music/mcp',
        operation: 'resolve',
      },
      reasons: ['certification_required'],
      requiredDogfoodMissions: ['public-music-identity-resolve'],
      requiredCertifications: ['channel', 'universal'],
    });
    expect(result.executionContractDigest).toBe(read.executionContractDigest);
    expect(result.capabilityRevisionDigest).toBe(read.capabilityRevisionDigest);
  });

  it('rejects the canonical release write even when the profile supplies no policy for privacy', () => {
    const verdict = compileCapabilityCompatibility(
      release,
      {
        ...profile,
        policies: { ...profile.policies, dataClasses: { state: 'unknown' } },
      },
      at
    );
    expect(verdict.status).toBe('incompatible');
    expect(verdict.reasons).toEqual(
      expect.arrayContaining([
        'effect_unsupported',
        'internal_disclosure_only',
        'requirement_unsupported',
      ])
    );
    expect(
      buildCapabilityCandidate(release.capabilityId, profile, target, at)
        .candidate
    ).toBeNull();
  });

  it('blocks unknown, expired, future, and malformed policy evidence', () => {
    const stale = {
      ...profile.policies.confirmations,
      expiresAt: at.toISOString(),
    };
    const future = {
      ...profile.policies.transport,
      effectiveAt: '2026-12-05T00:00:00Z',
    };
    const malformed = {
      ...profile.policies.effects,
      evidenceDigest: 'not-a-digest',
    };
    const result = compileCapabilityCompatibility(
      read,
      {
        ...profile,
        policies: {
          ...profile.policies,
          confirmations: stale,
          transport: future,
          effects: malformed,
          dataClasses: { state: 'unknown' },
        },
      },
      at
    );
    expect(result.status).toBe('blocked');
    expect(result.reasons).toEqual(
      expect.arrayContaining([
        'policy_stale:confirmations',
        'policy_stale:transport',
        'policy_unknown:effects',
        'policy_unknown:dataClasses',
      ])
    );
  });

  it('requires a verified lossless render adapter and never emits untransformed bytes', () => {
    const textProfile = {
      ...profile,
      policies: {
        ...profile.policies,
        results: verified({ native: ['text'], losslessJsonText: true }),
      },
    };
    const result = buildCapabilityCandidate(
      read.capabilityId,
      textProfile,
      target,
      at
    );
    expect(result.compatibility?.status).toBe(
      'compatible_after_transformation'
    );
    expect(result.candidate).toBeNull();
    const lossy = {
      ...textProfile,
      policies: {
        ...textProfile.policies,
        results: verified({ native: ['text'], losslessJsonText: false }),
      },
    };
    expect(compileCapabilityCompatibility(read, lossy, at)).toMatchObject({
      status: 'incompatible',
      reasons: ['result_type_unsupported'],
    });
  });

  it('blocks a capability version change presented with the old digest', () => {
    const tampered = {
      ...read,
      declaration: {
        ...read.declaration,
        version: read.declaration.version + 1,
      },
    };
    expect(compileCapabilityCompatibility(tampered, profile, at)).toMatchObject(
      {
        status: 'blocked',
        reasons: ['capability_digest_mismatch'],
      }
    );
    const revised = { ...tampered, ...digestCapabilityContract(tampered) };
    expect(compileCapabilityCompatibility(revised, profile, at)).toMatchObject({
      status: 'certification_required',
      executionContractDigest: read.executionContractDigest,
    });
    expect(revised.capabilityRevisionDigest).not.toBe(
      read.capabilityRevisionDigest
    );
  });

  it('blocks product entitlements with no verified channel binding', () => {
    const contract = {
      ...read,
      productPolicy: {
        ...read.productPolicy,
        entitlementKeys: ['canAccessMerchCreation'] as const,
      },
    };
    expect(
      compileCapabilityCompatibility(
        { ...contract, ...digestCapabilityContract(contract) },
        profile,
        at
      )
    ).toMatchObject({
      status: 'blocked',
      reasons: ['product_entitlement_binding_unavailable'],
    });
  });

  it('does not infer runtime transport availability or allow a different schema dialect', () => {
    const missingMcp = {
      ...read,
      execution: { ...read.execution, transports: [] },
    };
    const declared = { ...missingMcp, ...digestCapabilityContract(missingMcp) };
    expect(compileCapabilityCompatibility(declared, profile, at)).toMatchObject(
      {
        status: 'blocked',
        reasons: ['runtime_transport_unavailable'],
      }
    );
    const invalidDialect = {
      ...profile,
      policies: {
        ...profile.policies,
        schemaDialect: verified('draft-2020-12' as const),
      },
    };
    expect(
      compileCapabilityCompatibility(read, invalidDialect, at)
    ).toMatchObject({
      status: 'incompatible',
      reasons: ['schema_dialect_unsupported'],
    });
  });

  it('requires the exact entitlement identifier even if an action requirement of that kind is supported', () => {
    const registered = {
      ...read,
      execution: {
        ...read.execution,
        requirements: [
          { type: 'entitlement' as const, key: 'canEditSmartLinks' },
        ],
      },
    };
    const requested = {
      ...registered,
      ...digestCapabilityContract(registered),
    };
    const narrowerProfile = {
      ...profile,
      policies: {
        ...profile.policies,
        requirements: verified([
          { type: 'entitlement' as const, key: 'other-entitlement' },
        ]),
      },
    };
    expect(
      compileCapabilityCompatibility(requested, narrowerProfile, at)
    ).toMatchObject({
      status: 'incompatible',
      reasons: ['requirement_unsupported'],
    });
  });

  it('reevaluates all supplied profiles against the same revision in a deterministic order', () => {
    const revised = { ...profile, id: 'alternate', revision: 2 };
    const results = compileCapabilityChannels(read, [profile, revised], at);
    expect(results.map(result => result.channelId)).toEqual([
      'alternate',
      'review-fixture',
    ]);
    expect(results[0]?.profileRevisionDigest).not.toBe(
      results[1]?.profileRevisionDigest
    );
    expect(() =>
      compileCapabilityChannels(read, [profile, profile], at)
    ).toThrow('duplicate channel profile identity');
  });
});

describe('deterministic private capability candidates', () => {
  it('binds the exact canonical contract, runtime and channel without leaking destination identity into tool bytes', () => {
    const first = buildCapabilityCandidate(
      read.capabilityId,
      profile,
      target,
      at
    ).candidate;
    assert(first, 'Expected a candidate for the canonical read');
    const equivalent = {
      ...profile,
      policies: Object.fromEntries(
        Object.entries(profile.policies).reverse()
      ) as typeof profile.policies,
    };
    expect(
      buildCapabilityCandidate(read.capabilityId, equivalent, target, at)
        .candidate
    ).toEqual(first);
    expect(first.binding.artifactSha256).toBe(sha256(first.bytes));
    expect(first.bindingDigest).toBe(sha256(canonicalJson(first.binding)));
    expect(first.bytes).not.toContain(target.targetProviderAccount);
    expect(first.bytes).not.toContain(target.targetProviderOrganization);
    expect(JSON.parse(first.bytes)).toMatchObject({
      capabilityVersion: read.declaration.version,
      tool: {
        reference: { kind: 'public_read', id: 'music.resolve', version: 1 },
        effect: 'read',
        transport: { channel: 'mcp' },
        authorizationRequirements: [],
        inputSchema: read.execution.inputSchema,
        outputSchema: read.execution.outputSchema,
      },
    });
    const otherTarget = {
      ...target,
      targetProviderAccount: 'new-fixture-account',
      policyEpoch: 2,
    };
    const rebound = buildCapabilityCandidate(
      read.capabilityId,
      profile,
      otherTarget,
      at
    ).candidate;
    assert(rebound, 'Expected a candidate for the second target');
    expect(rebound.bytes).toBe(first.bytes);
    expect(rebound.bindingDigest).not.toBe(first.bindingDigest);
    const revised = buildCapabilityCandidate(
      read.capabilityId,
      { ...profile, revision: 2 },
      target,
      at
    ).candidate;
    assert(revised, 'Expected a candidate for the second profile revision');
    expect(revised.binding.artifactSha256).not.toBe(
      first.binding.artifactSha256
    );
  });

  it('uses canonical registry opt-in for generation and produces no draft for an undeclared feature', () => {
    expect(buildCapabilityCandidate('jovie-card', profile, target, at)).toEqual(
      {
        compatibility: null,
        candidate: null,
        reason: 'capability_not_declared',
      }
    );
  });

  it('does not issue an artifact on an unbound destination or an unregistered packaging adapter', () => {
    expect(
      buildCapabilityCandidate(
        read.capabilityId,
        profile,
        { ...target, targetProviderOrganization: '' },
        at
      )
    ).toMatchObject({
      candidate: null,
      reason: 'incomplete_target_binding',
    });
    expect(
      buildCapabilityCandidate(
        read.capabilityId,
        { ...profile, packagingAdapterRevision: 'unregistered/v2' },
        target,
        at
      )
    ).toMatchObject({
      candidate: null,
      reason: 'unsupported_adapter_revision',
    });
  });
});

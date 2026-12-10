import {
  digestCapabilityContract,
  type ResolvedCapabilityContract,
} from './capability-contract';
import { canonicalJson, sha256 } from './hash';

type Execution = ResolvedCapabilityContract['execution'];
type Requirement = Execution['requirements'][number];
type Transport = Execution['transports'][number];

type PolicyDimension<T> =
  | { readonly state: 'unknown' | 'unsupported' }
  | {
      readonly state: 'verified';
      readonly evidenceDigest: string;
      readonly effectiveAt: string;
      readonly expiresAt: string;
      readonly value: T;
    };

/** Policy snapshots are supplied by the channel-profile owner. */
export interface CapabilityChannelProfile {
  readonly id: string;
  readonly revision: number;
  readonly protocol: string;
  readonly packagingAdapterRevision: string;
  readonly policies: {
    readonly effects: PolicyDimension<readonly Execution['effect'][]>;
    readonly confirmations: PolicyDimension<
      readonly Execution['confirmation'][]
    >;
    readonly requirements: PolicyDimension<readonly Requirement[]>;
    readonly dataClasses: PolicyDimension<readonly string[]>;
    readonly transport: PolicyDimension<Transport['channel']>;
    readonly schemaDialect: PolicyDimension<'draft-7' | 'draft-2020-12'>;
    readonly results: PolicyDimension<{
      readonly native: readonly string[];
      readonly losslessJsonText: boolean;
    }>;
    readonly assurance: PolicyDimension<readonly string[]>;
  };
}

type PolicyName = keyof CapabilityChannelProfile['policies'];
type PolicyReason =
  `policy_${'unknown' | 'unsupported' | 'stale'}:${PolicyName}`;

type Reason =
  | PolicyReason
  | 'profile_identity_invalid'
  | 'capability_digest_mismatch'
  | 'internal_disclosure_only'
  | 'product_access_unavailable'
  | 'product_entitlement_binding_unavailable'
  | 'effect_unsupported'
  | 'confirmation_unsupported'
  | 'requirement_unsupported'
  | 'data_class_unsupported'
  | 'runtime_transport_unavailable'
  | 'schema_dialect_unsupported'
  | 'result_type_unsupported'
  | 'lossless_result_adapter_required'
  | 'certification_required';

export interface CapabilityCompatibility {
  readonly status:
    | 'compatible'
    | 'incompatible'
    | 'compatible_after_transformation'
    | 'certification_required'
    | 'blocked';
  readonly reasons: readonly Reason[];
  readonly capabilityId: string;
  readonly capabilityRevisionDigest: string;
  readonly executionContractDigest: string;
  readonly channelId: string;
  readonly profileRevisionDigest: string;
  readonly packagingAdapterRevision: string;
  readonly requiredDogfoodMissions: readonly string[];
  readonly requiredCertifications: readonly string[];
  readonly transport?: Transport;
}

const DIGEST = /^[a-f0-9]{64}$/u;
const PROFILE_TOKEN = /^[a-z0-9][a-z0-9._/-]{0,127}$/u;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u;

type PolicyIssue = 'unknown' | 'unsupported' | 'stale';

function policyIssue(
  dimension: PolicyDimension<unknown> | undefined,
  now: number
): PolicyIssue | null {
  if (!dimension || dimension.state === 'unknown') return 'unknown';
  if (dimension.state === 'unsupported') return 'unsupported';
  if (dimension.state !== 'verified' || !DIGEST.test(dimension.evidenceDigest))
    return 'unknown';
  if (
    !ISO_INSTANT.test(dimension.effectiveAt) ||
    !ISO_INSTANT.test(dimension.expiresAt)
  )
    return 'stale';
  const effective = Date.parse(dimension.effectiveAt);
  const expires = Date.parse(dimension.expiresAt);
  return Number.isFinite(now) && effective <= now && now < expires
    ? null
    : 'stale';
}

function isStringList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every(item => typeof item === 'string' && item.length > 0)
  );
}

function requirementsSatisfied<T>(
  wanted: readonly T[],
  allowed: readonly T[]
): boolean {
  return wanted.every(value => allowed.includes(value));
}

/** An unknown dimension blocks. A known prohibition remains a hard denial. */
export function compileCapabilityCompatibility(
  capability: ResolvedCapabilityContract,
  profile: CapabilityChannelProfile,
  at: Date
): CapabilityCompatibility {
  const { declaration, execution, capabilityId } = capability;
  const { executionContractDigest, capabilityRevisionDigest } =
    digestCapabilityContract(capability);
  const base = {
    capabilityId,
    capabilityRevisionDigest,
    executionContractDigest,
    channelId: profile.id,
    profileRevisionDigest: sha256(canonicalJson(profile)),
    packagingAdapterRevision: profile.packagingAdapterRevision,
    requiredDogfoodMissions: declaration.requiredDogfoodMissions,
    requiredCertifications: declaration.requiredCertifications,
  };
  const deny: Reason[] = [];
  const blocked: Reason[] = [];

  if (
    !PROFILE_TOKEN.test(profile.id) ||
    !PROFILE_TOKEN.test(profile.protocol) ||
    !PROFILE_TOKEN.test(profile.packagingAdapterRevision) ||
    !Number.isSafeInteger(profile.revision) ||
    profile.revision < 1
  ) {
    blocked.push('profile_identity_invalid');
  }
  if (
    executionContractDigest !== capability.executionContractDigest ||
    capabilityRevisionDigest !== capability.capabilityRevisionDigest
  ) {
    blocked.push('capability_digest_mismatch');
  }
  if (
    declaration.disclosure !== 'channel_candidate' ||
    capability.productPolicy.publication === 'internal_only'
  )
    deny.push('internal_disclosure_only');
  if (
    capability.productPolicy.access === 'unavailable' ||
    capability.productPolicy.access === 'interest_capture'
  ) {
    deny.push('product_access_unavailable');
  }
  if (
    capability.productPolicy.access === 'enrolled' ||
    capability.productPolicy.entitlementKeys.length
  )
    blocked.push('product_entitlement_binding_unavailable');

  const now = at.getTime();
  function policyValue<K extends PolicyName, T>(
    name: K,
    dimension: PolicyDimension<T> | undefined,
    valid: (value: T) => boolean
  ): T | undefined {
    const issue = policyIssue(dimension, now);
    if (issue === 'unsupported') {
      deny.push(`policy_unsupported:${name}`);
    } else if (
      issue ||
      dimension?.state !== 'verified' ||
      !valid(dimension.value)
    ) {
      blocked.push(`policy_${issue ?? 'unknown'}:${name}`);
    } else {
      return dimension.value;
    }
  }

  const { policies } = profile;
  const effects = policyValue('effects', policies?.effects, isStringList);
  const confirmations = policyValue(
    'confirmations',
    policies?.confirmations,
    isStringList
  );
  const requirements = policyValue(
    'requirements',
    policies?.requirements,
    Array.isArray
  );
  const dataClasses = policyValue(
    'dataClasses',
    policies?.dataClasses,
    isStringList
  );
  const transportChannel = policyValue(
    'transport',
    policies?.transport,
    value => ['api', 'cli', 'mcp'].includes(value)
  );
  const schemaDialect = policyValue(
    'schemaDialect',
    policies?.schemaDialect,
    value => typeof value === 'string'
  );
  const results = policyValue(
    'results',
    policies?.results,
    value =>
      !!value &&
      isStringList(value.native) &&
      typeof value.losslessJsonText === 'boolean'
  );
  const assurance = policyValue('assurance', policies?.assurance, isStringList);

  if (effects && !effects.includes(execution.effect))
    deny.push('effect_unsupported');
  if (confirmations && !confirmations.includes(execution.confirmation))
    deny.push('confirmation_unsupported');
  if (
    requirements &&
    !execution.requirements.every(requirement =>
      requirements.some(
        allowed => canonicalJson(allowed) === canonicalJson(requirement)
      )
    )
  ) {
    deny.push('requirement_unsupported');
  }
  if (
    dataClasses &&
    !requirementsSatisfied(declaration.dataClasses, dataClasses)
  )
    deny.push('data_class_unsupported');
  if (schemaDialect && schemaDialect !== execution.schemaDialect)
    deny.push('schema_dialect_unsupported');
  const transport = execution.transports.find(
    item => item.channel === transportChannel
  );
  if (transportChannel && !transport)
    blocked.push('runtime_transport_unavailable');

  const missingResults = results
    ? declaration.resultTypes.filter(type => !results.native.includes(type))
    : [];
  const transformationRequired =
    missingResults.length === 1 &&
    missingResults[0] === 'structured_json' &&
    results?.losslessJsonText &&
    results.native.includes('text');
  if (missingResults.length && !transformationRequired)
    deny.push('result_type_unsupported');
  if (deny.length) return { ...base, status: 'incompatible', reasons: deny };
  if (blocked.length) return { ...base, status: 'blocked', reasons: blocked };
  const requiredCertifications = [
    ...new Set([...base.requiredCertifications, ...(assurance ?? [])]),
  ].sort();
  const qualified = {
    ...base,
    requiredCertifications,
    ...(transport ? { transport } : {}),
  };
  if (transformationRequired)
    return {
      ...qualified,
      status: 'compatible_after_transformation',
      reasons: ['lossless_result_adapter_required'],
    };
  if (requiredCertifications.length || base.requiredDogfoodMissions.length)
    return {
      ...qualified,
      status: 'certification_required',
      reasons: ['certification_required'],
    };
  return { ...qualified, status: 'compatible', reasons: [] };
}

/** Recompile all supplied channel snapshots from a new source revision. */
export function compileCapabilityChannels(
  capability: ResolvedCapabilityContract,
  profiles: readonly CapabilityChannelProfile[],
  at: Date
): readonly CapabilityCompatibility[] {
  const byId = [...profiles].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  );
  if (
    byId.some(
      (profile, index) => index > 0 && profile.id === byId[index - 1]?.id
    )
  ) {
    throw new Error('duplicate channel profile identity');
  }
  return byId.map(profile =>
    compileCapabilityCompatibility(capability, profile, at)
  );
}

import {
  type CapabilityChannelProfile,
  compileCapabilityCompatibility,
} from './capability-compatibility';
import { resolveCapabilityContract } from './capability-contract';
import { canonicalJson, sha256 } from './hash';

export const CAPABILITY_CANDIDATE_ADAPTER_REVISION = 'jovie-capability-tool/v1';

/** Runtime and destination references are bound in the receipt, outside the tool bytes. */
export interface CapabilityCandidateTarget {
  readonly runtimeRepository: string;
  readonly runtimeCommitSha: string;
  readonly deploymentId: string;
  readonly runtimeEnvironment: string;
  readonly targetProviderAccount: string;
  readonly targetProviderOrganization: string;
  readonly targetProviderEnvironment: string;
  readonly allowedOperation: 'submit' | 'update';
  readonly policyEpoch: number;
}

const BOUNDED_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/u;
const GIT_SHA = /^[0-9a-f]{40}$/u;

function isBoundTarget(target: CapabilityCandidateTarget): boolean {
  const refs = [
    target.runtimeRepository,
    target.deploymentId,
    target.runtimeEnvironment,
    target.targetProviderAccount,
    target.targetProviderOrganization,
    target.targetProviderEnvironment,
  ];
  return (
    refs.every(ref => typeof ref === 'string' && BOUNDED_ID.test(ref)) &&
    GIT_SHA.test(target.runtimeCommitSha) &&
    (target.allowedOperation === 'submit' ||
      target.allowedOperation === 'update') &&
    Number.isSafeInteger(target.policyEpoch) &&
    target.policyEpoch > 0
  );
}

/** Package only the reviewed source fields. This result carries no publication authority. */
export function buildCapabilityCandidate(
  capabilityId: string,
  profile: CapabilityChannelProfile,
  target: CapabilityCandidateTarget,
  at: Date
) {
  const capability = resolveCapabilityContract(capabilityId);
  if (!capability)
    return {
      compatibility: null,
      candidate: null,
      reason: 'capability_not_declared',
    } as const;
  const compatibility = compileCapabilityCompatibility(capability, profile, at);
  if (
    !compatibility.transport ||
    (compatibility.status !== 'compatible' &&
      compatibility.status !== 'certification_required')
  ) {
    return {
      compatibility,
      candidate: null,
      reason: 'ineligible_capability',
    } as const;
  }
  if (
    profile.packagingAdapterRevision !== CAPABILITY_CANDIDATE_ADAPTER_REVISION
  ) {
    return {
      compatibility,
      candidate: null,
      reason: 'unsupported_adapter_revision',
    } as const;
  }
  if (!isBoundTarget(target)) {
    return {
      compatibility,
      candidate: null,
      reason: 'incomplete_target_binding',
    } as const;
  }
  const { execution, declaration } = capability;
  const bytes =
    canonicalJson({
      schema: CAPABILITY_CANDIDATE_ADAPTER_REVISION,
      channelId: compatibility.channelId,
      protocol: profile.protocol,
      capabilityId,
      capabilityVersion: declaration.version,
      capabilityRevisionDigest: compatibility.capabilityRevisionDigest,
      executionContractDigest: compatibility.executionContractDigest,
      profileRevisionDigest: compatibility.profileRevisionDigest,
      tool: {
        reference: execution.reference,
        userJob: declaration.userJob,
        publicDataBoundary: execution.publicDataBoundary,
        transport: compatibility.transport,
        effect: execution.effect,
        confirmation: execution.confirmation,
        authorizationRequirements: execution.requirements,
        schemaDialect: execution.schemaDialect,
        inputSchema: execution.inputSchema,
        outputSchema: execution.outputSchema,
        errorSchema: execution.errorSchema,
        resultTypes: declaration.resultTypes,
      },
    }) + '\n';
  const artifactSha256 = sha256(bytes);
  const binding = {
    capabilityId,
    capabilityRevisionDigest: compatibility.capabilityRevisionDigest,
    executionContractDigest: compatibility.executionContractDigest,
    runtimeRepository: target.runtimeRepository,
    runtimeCommitSha: target.runtimeCommitSha,
    deploymentId: target.deploymentId,
    runtimeEnvironment: target.runtimeEnvironment,
    channelId: compatibility.channelId,
    profileRevisionDigest: compatibility.profileRevisionDigest,
    packagingAdapterRevision: compatibility.packagingAdapterRevision,
    artifactSha256,
    targetProviderAccount: target.targetProviderAccount,
    targetProviderOrganization: target.targetProviderOrganization,
    targetProviderEnvironment: target.targetProviderEnvironment,
    allowedOperation: target.allowedOperation,
    policyEpoch: target.policyEpoch,
  } as const;
  return {
    compatibility,
    candidate: {
      bytes,
      binding,
      bindingDigest: sha256(canonicalJson(binding)),
    },
    reason: null,
  } as const;
}

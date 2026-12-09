import 'server-only';

import {
  type ActionConfirmation,
  type ActionEffect,
  type ActionRequirement,
  buildDescriptorPayload,
  getActionDescriptor,
} from '@jovie/action-contracts';
import { z } from 'zod';
import {
  type CapabilityDistributionDeclaration,
  CapabilityDistributionDeclarationSchema,
  type CapabilityExecutionReference,
  CapabilityExecutionReferenceSchema,
} from '@/data/product-truth/distribution-declaration.schema';
import {
  type CapabilityDefinition,
  getProductCapability,
} from '@/data/product-truth/registry';
import { CapabilitySchema } from '@/data/product-truth/registry.schema';
import {
  musicResolveFailureSchema,
  musicResolveOutputSchema,
  musicResolveSchema,
} from '@/lib/music-resolver/public-schemas';
import { canonicalJson, sha256 } from './hash';

const DistributableCapabilitySchema = CapabilitySchema.safeExtend({
  distribution: CapabilityDistributionDeclarationSchema,
});

type ExecutionTransport = Readonly<{
  channel: 'api' | 'cli' | 'mcp';
  target: string;
  operation?: string;
}>;

export interface ResolvedCapabilityExecution {
  readonly reference: CapabilityExecutionReference;
  readonly effect: 'read' | ActionEffect;
  readonly confirmation: ActionConfirmation;
  readonly requirements: readonly Readonly<ActionRequirement>[];
  readonly schemaDialect: 'draft-7' | 'draft-2020-12';
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly outputSchema: Readonly<Record<string, unknown>>;
  readonly errorSchema?: Readonly<Record<string, unknown>>;
  readonly publicDataBoundary: 'public-music-catalog' | null;
  readonly supportedChannels: readonly string[];
  readonly runtimeChannels: readonly string[];
  readonly transports: readonly ExecutionTransport[];
}

export interface ResolvedCapabilityContract {
  readonly capabilityId: string;
  readonly declaration: CapabilityDistributionDeclaration;
  readonly execution: ResolvedCapabilityExecution;
  readonly productPolicy: Readonly<
    Pick<
      CapabilityDefinition,
      'maturity' | 'access' | 'publication' | 'entitlementKeys'
    >
  >;
  readonly capabilityRevisionDigest: string;
  readonly executionContractDigest: string;
}

function freezeSnapshot<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const entry of Object.values(value)) freezeSnapshot(entry);
    Object.freeze(value);
  }
  return value;
}

export function resolveCapabilityExecution(
  input: CapabilityExecutionReference
): ResolvedCapabilityExecution {
  const reference = CapabilityExecutionReferenceSchema.parse(input);
  if (reference.kind === 'action') {
    const descriptor = getActionDescriptor(reference.id);
    if (reference.version !== descriptor.schemaVersion) {
      throw new Error('The requested action schema revision is unavailable.');
    }
    const payload = buildDescriptorPayload(descriptor);
    return freezeSnapshot({
      reference,
      effect: payload.effect,
      confirmation: payload.confirmation,
      requirements: payload.requirements.map(requirement => ({
        ...requirement,
      })),
      schemaDialect: 'draft-2020-12',
      inputSchema: payload.inputSchema,
      outputSchema: payload.outputSchema,
      publicDataBoundary: null,
      supportedChannels: payload.supportedChannels,
      // The manifest declares supported channels. It does not attest runtime bindings.
      runtimeChannels: [],
      transports: [],
    });
  }

  if (reference.id !== 'music.resolve' || reference.version !== 1) {
    throw new Error(
      'The requested public read contract revision is unavailable.'
    );
  }
  const transports: readonly ExecutionTransport[] = [
    { channel: 'api', target: '/api/v1/music/resolve', operation: 'POST' },
    { channel: 'cli', target: 'jovie music resolve' },
    { channel: 'mcp', target: '/api/music/mcp', operation: 'resolve' },
  ];
  const channels = transports.map(transport => transport.channel);
  return freezeSnapshot({
    reference,
    effect: 'read',
    confirmation: 'none',
    requirements: [],
    schemaDialect: 'draft-7',
    inputSchema: z.toJSONSchema(musicResolveSchema, { target: 'draft-7' }),
    outputSchema: z.toJSONSchema(musicResolveOutputSchema, {
      target: 'draft-7',
    }),
    errorSchema: z.toJSONSchema(musicResolveFailureSchema, {
      target: 'draft-7',
    }),
    publicDataBoundary: 'public-music-catalog',
    supportedChannels: channels,
    runtimeChannels: channels,
    transports,
  });
}

export function digestCapabilityContract(
  capability: Pick<
    ResolvedCapabilityContract,
    'capabilityId' | 'declaration' | 'execution' | 'productPolicy'
  >
): Pick<
  ResolvedCapabilityContract,
  'capabilityRevisionDigest' | 'executionContractDigest'
> {
  const executionContractDigest = sha256(canonicalJson(capability.execution));
  const capabilityRevisionDigest = sha256(
    canonicalJson({
      capabilityId: capability.capabilityId,
      declaration: capability.declaration,
      productPolicy: capability.productPolicy,
      executionContractDigest,
    })
  );
  return { capabilityRevisionDigest, executionContractDigest };
}

export function resolveCapabilityContract(
  capabilityId: string
): ResolvedCapabilityContract | null {
  const capability = getProductCapability(capabilityId);
  if (!capability?.distribution) return null;

  const {
    distribution: declaration,
    access,
    publication,
    maturity,
  } = DistributableCapabilitySchema.parse({ id: capabilityId, ...capability });

  const execution = resolveCapabilityExecution(declaration.execution);
  if (
    (declaration.retry === 'idempotent_read' && execution.effect !== 'read') ||
    (declaration.recovery === 'no_side_effect' &&
      execution.effect !== 'read' &&
      execution.effect !== 'navigation')
  ) {
    throw new Error(
      'Distribution metadata contradicts the canonical execution effect.'
    );
  }
  if (
    execution.publicDataBoundary &&
    !declaration.dataClasses.includes(execution.publicDataBoundary)
  ) {
    throw new Error(
      'Distribution metadata omits the canonical public data class.'
    );
  }

  const snapshot = {
    capabilityId,
    declaration,
    execution,
    productPolicy: {
      access,
      publication,
      maturity,
      entitlementKeys: [...capability.entitlementKeys],
    },
  };
  return freezeSnapshot({ ...snapshot, ...digestCapabilityContract(snapshot) });
}

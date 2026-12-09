import {
  buildDescriptorPayload,
  releaseCreateAction,
} from '@jovie/action-contracts';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CapabilityDistributionDeclarationSchema } from '@/data/product-truth/distribution-declaration.schema';
import * as productTruth from '@/data/product-truth/registry';
import { CapabilitySchema } from '@/data/product-truth/registry.schema';
import {
  musicResolveFailureSchema,
  musicResolveOutputSchema,
  musicResolveSchema,
} from '@/lib/music-resolver/public-schemas';
import {
  digestCapabilityContract,
  resolveCapabilityContract,
  resolveCapabilityExecution,
} from './capability-contract';

function requireContract(id: string) {
  const contract = resolveCapabilityContract(id);
  if (!contract)
    throw new Error(`Expected a capability declaration for ${id}.`);
  return contract;
}

describe('canonical distribution declarations', () => {
  it('keeps unknown and non-opted-in capabilities out of distribution', () => {
    expect(resolveCapabilityContract('unknown-capability')).toBeNull();
    expect(resolveCapabilityContract('smart-links')).toBeNull();
  });

  it('resolves the public music API, packaged CLI, and MCP through the existing schemas', () => {
    const { declaration, execution, productPolicy } = requireContract(
      'public-music-identity'
    );
    expect(declaration).toMatchObject({
      disclosure: 'channel_candidate',
      retry: 'idempotent_read',
      dataClasses: ['public-music-catalog'],
      resultTypes: ['structured_json'],
    });
    expect(productPolicy).toEqual({
      access: 'open',
      entitlementKeys: [],
      maturity: 'general_availability',
      publication: 'public',
    });
    expect(execution).toEqual({
      reference: { kind: 'public_read', id: 'music.resolve', version: 1 },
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
      supportedChannels: ['api', 'cli', 'mcp'],
      runtimeChannels: ['api', 'cli', 'mcp'],
      transports: [
        { channel: 'api', target: '/api/v1/music/resolve', operation: 'POST' },
        { channel: 'cli', target: 'jovie music resolve' },
        { channel: 'mcp', target: '/api/music/mcp', operation: 'resolve' },
      ],
    });
  });

  it('keeps the canonical release draft a protected write even when its descriptor declares channels', () => {
    const { declaration, execution } = requireContract('release-launch');
    const descriptor = buildDescriptorPayload(releaseCreateAction);

    expect(declaration.disclosure).toBe('internal_only');
    expect(execution).toEqual({
      reference: { kind: 'action', id: 'release.create', version: 1 },
      effect: 'internal_write',
      confirmation: descriptor.confirmation,
      requirements: descriptor.requirements,
      schemaDialect: 'draft-2020-12',
      inputSchema: descriptor.inputSchema,
      outputSchema: descriptor.outputSchema,
      publicDataBoundary: null,
      supportedChannels: descriptor.supportedChannels,
      runtimeChannels: [],
      transports: [],
    });
  });

  it('rejects missing, mismatched, and stale execution references', () => {
    expect(() =>
      resolveCapabilityExecution({
        kind: 'action',
        id: 'release.create',
        version: 2,
      })
    ).toThrow('action schema revision');
    expect(() =>
      resolveCapabilityExecution({
        kind: 'public_read',
        id: 'music.resolve',
        version: 2,
      })
    ).toThrow('public read contract revision');
    expect(() =>
      resolveCapabilityExecution({
        kind: 'public_read',
        id: 'release.create',
        version: 1,
      })
    ).toThrow('public read contract revision');
    expect(
      CapabilityDistributionDeclarationSchema.safeParse({
        ...requireContract('release-launch').declaration,
        execution: { kind: 'action', id: 'action.from-a-wrapper', version: 1 },
      }).success
    ).toBe(false);
  });

  it('rejects declaration overrides of authoritative action metadata', () => {
    const { declaration, execution } = requireContract('release-launch');
    expect(
      CapabilityDistributionDeclarationSchema.safeParse({
        ...declaration,
        execution: { ...execution.reference, effect: 'read', requirements: [] },
      }).success
    ).toBe(false);
  });

  it('does not mark an inaccessible or internal product as a channel candidate', () => {
    const capability = productTruth.getProductCapability(
      'public-music-identity'
    );
    for (const restriction of [
      { publication: 'internal_only' },
      { access: 'unavailable' },
      { access: 'interest_capture' },
    ]) {
      expect(
        CapabilitySchema.safeParse({
          ...capability,
          id: 'public-music-identity',
          ...restriction,
        }).success
      ).toBe(false);
    }
  });

  it('rejects read-only retry and recovery claims for a canonical write', () => {
    const capability = productTruth.getProductCapability('release-launch');
    if (!capability?.distribution)
      throw new Error('Expected a draft write declaration.');
    const read = vi.spyOn(productTruth, 'getProductCapability');
    try {
      for (const claim of [
        { retry: 'idempotent_read' },
        { recovery: 'no_side_effect' },
      ] as const) {
        read.mockReturnValueOnce({
          ...capability,
          distribution: { ...capability.distribution, ...claim },
        });
        expect(() => resolveCapabilityContract('release-launch')).toThrow(
          'contradicts the canonical execution effect'
        );
      }
    } finally {
      read.mockRestore();
    }
  });

  it('rejects a declaration that omits the canonical public data class', () => {
    const capability = productTruth.getProductCapability(
      'public-music-identity'
    );
    if (!capability?.distribution)
      throw new Error('Expected a public read declaration.');
    const read = vi.spyOn(productTruth, 'getProductCapability');
    try {
      read.mockReturnValueOnce({
        ...capability,
        distribution: {
          ...capability.distribution,
          dataClasses: ['workspace-release-draft'],
        },
      });
      expect(() => resolveCapabilityContract('public-music-identity')).toThrow(
        'omits the canonical public data class'
      );
    } finally {
      read.mockRestore();
    }
  });
});

describe('capability revision binding', () => {
  it('produces frozen source snapshots with stable canonical digests', () => {
    const first = requireContract('public-music-identity');
    const second = requireContract('public-music-identity');
    expect(first).toEqual(second);
    expect(digestCapabilityContract(first)).toEqual({
      capabilityRevisionDigest: first.capabilityRevisionDigest,
      executionContractDigest: first.executionContractDigest,
    });
    expect(first.capabilityRevisionDigest).toMatch(/^[a-f0-9]{64}$/u);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.declaration.dataClasses)).toBe(true);
    expect(Object.isFrozen(first.execution.outputSchema)).toBe(true);
    expect(Object.isFrozen(first.execution.transports[0])).toBe(true);
  });

  it('changes the capability digest when disclosure or product access changes', () => {
    const contract = requireContract('public-music-identity');
    for (const changed of [
      {
        ...contract,
        declaration: {
          ...contract.declaration,
          disclosure: 'internal_only' as const,
        },
      },
      {
        ...contract,
        productPolicy: {
          ...contract.productPolicy,
          access: 'enrolled' as const,
        },
      },
      {
        ...contract,
        productPolicy: {
          ...contract.productPolicy,
          entitlementKeys: ['canAccessMerchCreation' as const],
        },
      },
    ]) {
      const next = digestCapabilityContract(changed);
      expect(next.capabilityRevisionDigest).not.toBe(
        contract.capabilityRevisionDigest
      );
      expect(next.executionContractDigest).toBe(
        contract.executionContractDigest
      );
    }
  });

  it('changes both digests when execution schema bytes change', () => {
    const contract = requireContract('public-music-identity');
    const next = digestCapabilityContract({
      ...contract,
      execution: {
        ...contract.execution,
        outputSchema: {
          ...contract.execution.outputSchema,
          description: 'Revised contract.',
        },
      },
    });
    expect(next.capabilityRevisionDigest).not.toBe(
      contract.capabilityRevisionDigest
    );
    expect(next.executionContractDigest).not.toBe(
      contract.executionContractDigest
    );
  });
});

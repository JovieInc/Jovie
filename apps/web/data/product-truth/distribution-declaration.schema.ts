import { ACTION_IDS } from '@jovie/action-contracts';
import { z } from 'zod';

const referenceId = z.string().regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/u);
const references = z.array(referenceId).min(1).readonly();
const version = z.number().int().positive();

export const CapabilityExecutionReferenceSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('action'),
      id: z.enum(ACTION_IDS),
      version,
    }),
    z.strictObject({
      kind: z.literal('public_read'),
      id: referenceId,
      version,
    }),
  ])
  .readonly();

export const CapabilityDistributionDeclarationSchema = z
  .strictObject({
    version,
    execution: CapabilityExecutionReferenceSchema,
    userJob: z.string().trim().min(1),
    dataClasses: references,
    retry: z.enum(['idempotent_read', 'manual_only']),
    latencyClass: z.enum(['interactive', 'background', 'unclassified']),
    costClass: z.enum(['internal', 'provider_metered', 'unclassified']),
    recovery: z.enum(['no_side_effect', 'operator_reconcile']),
    requiredDogfoodMissions: references,
    requiredCertifications: z
      .array(z.enum(['universal', 'channel']))
      .min(1)
      .readonly(),
    disclosure: z.enum(['internal_only', 'channel_candidate']),
    resultTypes: z
      .array(z.enum(['structured_json', 'text']))
      .min(1)
      .readonly(),
  })
  .readonly();

export type CapabilityExecutionReference = z.infer<
  typeof CapabilityExecutionReferenceSchema
>;
export type CapabilityDistributionDeclaration = z.infer<
  typeof CapabilityDistributionDeclarationSchema
>;

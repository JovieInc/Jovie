import { z } from 'zod';
import {
  ASSET_VERSION_ORIGINS,
  ASSET_VERSION_ROLES,
  VERSION_STACK_WORK_TYPES,
} from '@/lib/db/schema/library-version-stacks';
import { AUDIO_VERSION_ROLES } from './version-stacks';

/**
 * Zod contracts for version stacks (JOV-9226). The API route and the server
 * write layer both parse through these, so a version can never be stored
 * without a SHA-256 checksum, a stem label for stems, or the consent and
 * license evidence its origin requires.
 */

const evidenceSchema = z
  .record(z.string(), z.unknown())
  .refine(value => Object.keys(value).length > 0, 'Evidence is empty')
  .refine(value => JSON.stringify(value).length <= 4096, 'Evidence too large');

export const workRefSchema = z.object({
  workType: z.enum(VERSION_STACK_WORK_TYPES),
  workId: z.uuid(),
});

const versionFieldsSchema = z.object({
  role: z.enum(ASSET_VERSION_ROLES),
  stemLabel: z.string().trim().min(1).max(64).nullish(),
  parentVersionId: z.uuid().nullish(),
  origin: z.enum(ASSET_VERSION_ORIGINS),
  checksumSha256: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{64}$/, 'Checksum must be a SHA-256 hex digest'),
  durationMs: z
    .number()
    .int()
    .positive()
    .max(24 * 60 * 60 * 1000)
    .nullish(),
  loudnessLufs: z.number().min(-70).max(10).nullish(),
  consentEvidence: evidenceSchema.nullish(),
  licenseEvidence: evidenceSchema.nullish(),
});

type VersionFields = z.infer<typeof versionFieldsSchema>;

/** Stems carry a label; generated audio carries consent; references a license. */
function refineVersionFields(value: VersionFields, ctx: z.RefinementCtx) {
  if (value.role === 'stem' && !value.stemLabel) {
    ctx.addIssue({
      code: 'custom',
      path: ['stemLabel'],
      message: 'Stems need a label',
    });
  }
  if (value.role !== 'stem' && value.stemLabel) {
    ctx.addIssue({
      code: 'custom',
      path: ['stemLabel'],
      message: 'Only stems take a label',
    });
  }
  if (value.origin === 'generated' && !value.consentEvidence) {
    ctx.addIssue({
      code: 'custom',
      path: ['consentEvidence'],
      message: 'Generated audio needs consent evidence',
    });
  }
  if (value.origin === 'reference' && !value.licenseEvidence) {
    ctx.addIssue({
      code: 'custom',
      path: ['licenseEvidence'],
      message: 'Reference files need license evidence',
    });
  }
}

/** POST body: a version from an audio blob the browser already uploaded. */
export const createVersionFromBlobSchema = workRefSchema
  .extend(versionFieldsSchema.shape)
  .extend({
    role: z.enum(AUDIO_VERSION_ROLES),
    blobUrl: z.url(),
    blobPathname: z.string().min(1).max(1024),
    fileName: z.string().trim().min(1).max(255),
    fileMimeType: z.string().max(255),
  })
  .superRefine(refineVersionFields);

export type CreateVersionFromBlobInput = z.infer<
  typeof createVersionFromBlobSchema
>;

export const markMasterInputSchema = workRefSchema.extend({
  versionId: z.uuid(),
  releaseId: z.uuid(),
  confirmReleased: z.boolean().optional(),
});

export type MarkMasterInput = z.infer<typeof markMasterInputSchema>;

/** Server write contract for any role (the route narrows to audio). */
export const assetVersionFieldsSchema =
  versionFieldsSchema.superRefine(refineVersionFields);

export type AssetVersionFields = z.input<typeof assetVersionFieldsSchema>;

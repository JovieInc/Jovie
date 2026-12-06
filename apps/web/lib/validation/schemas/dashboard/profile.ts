/**
 * Profile Validation Schemas
 *
 * Schemas for /api/dashboard/profile routes.
 */

import { z } from 'zod';
import { PERSON_FACT_UNIT_SYSTEMS } from '@/lib/profile/person-facts/registry';
import { isContentClean } from '../../content-filter';
import { httpUrlSchema, safeHttpUrlSchema } from '../base';

export const PROFILE_BIO_MAX_LENGTH = 512;

/** Shared target playlists validation, used by both profile and release actions */
export const targetPlaylistsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, 'Playlist name cannot be empty')
      .max(60, 'Playlist name must be 60 characters or fewer')
  )
  .max(5, 'Maximum 5 target playlists')
  .optional();

const profilePlaceSchema = z
  .preprocess(
    value => (typeof value === 'string' ? value.trim() : value),
    z.union([z.string().max(80), z.literal(''), z.null()]).optional()
  )
  .transform(value => (value === '' ? null : value));

/**
 * Profile settings validation schema.
 * Validates dashboard settings with strict mode and payload size limit.
 *
 * Pre-instantiated to avoid per-request Zod schema construction overhead.
 */
export const settingsSchema = z
  .object({
    marketing_emails: z.boolean().optional(),
    searchable: z.boolean().optional(),
    personFactsUnit: z.enum(PERSON_FACT_UNIT_SYSTEMS).optional(),
    /** TRK-6: suppress advertising pixels on this public profile. */
    youngAudience: z.boolean().optional(),
    exclude_self_from_analytics: z.boolean().optional(),
    require_double_opt_in: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const size = new TextEncoder().encode(JSON.stringify(value)).length;
    if (size > 1024) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Settings payload is too large',
      });
    }
  });

/**
 * Inferred TypeScript type for profile settings.
 */
export type ProfileSettings = z.infer<typeof settingsSchema>;

/**
 * Theme preference validation schema.
 * Supports both 'preference' and 'mode' keys for backwards compatibility.
 *
 * Pre-instantiated to avoid per-request Zod schema construction overhead.
 */
export const themeSchema = z
  .union([
    z
      .object({
        preference: z.enum(['light', 'dark', 'system']),
        highContrast: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        mode: z.enum(['light', 'dark', 'system']),
        highContrast: z.boolean().optional(),
      })
      .strict(),
  ])
  .transform(value => {
    const preference = 'preference' in value ? value.preference : value.mode;
    return { preference, mode: preference, highContrast: value.highContrast };
  });

/**
 * Inferred TypeScript type for theme preferences.
 */
export type ThemePreference = z.infer<typeof themeSchema>;

/**
 * Venmo handle validation schema.
 * Strips leading '@' symbol and validates format.
 *
 * Pre-instantiated to avoid per-request Zod schema construction overhead.
 */
export const venmoHandleSchema = z.preprocess(
  value => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    const withoutAt = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
    return withoutAt;
  },
  z
    .string()
    .min(1)
    .max(30)
    // Venmo allows letters, numbers, underscores, and hyphens
    .regex(/^[A-Za-z0-9_-]{1,30}$/)
    .transform(handle => `@${handle}`)
);

/**
 * Inferred TypeScript type for Venmo handle (normalized with @).
 */
export type VenmoHandle = z.infer<typeof venmoHandleSchema>;

/**
 * Creator type enum values.
 */
export const creatorTypeValues = [
  'artist',
  'podcaster',
  'influencer',
  'creator',
] as const;

/**
 * Creator type validation schema.
 */
export const creatorTypeSchema = z.enum(creatorTypeValues);

/**
 * Inferred TypeScript type for creator types.
 */
export type CreatorType = z.infer<typeof creatorTypeSchema>;

/**
 * Profile update validation schema.
 * Used for PUT /api/dashboard/profile requests.
 *
 * Note: Username validation uses external validateUsername function which
 * must be applied in the consuming route due to the superRefine pattern.
 * This schema is exported without username validation for reusability.
 *
 * Pre-instantiated to avoid per-request Zod schema construction overhead.
 */
export const profileUpdateSchema = z
  .object({
    /** Username (3-30 chars, validated externally) */
    username: z.string().trim().min(3).max(30).optional(),
    /** Display name (1-60 chars, content-filtered) */
    displayName: z
      .string()
      .trim()
      .min(1, 'Display name cannot be empty')
      .max(60, 'Display name must be 60 characters or fewer')
      .refine(val => isContentClean(val), {
        message: 'This name contains language that is not allowed',
      })
      .optional(),
    /** Profile bio (max 512 chars) */
    bio: z
      .string()
      .trim()
      .max(
        PROFILE_BIO_MAX_LENGTH,
        `Bio must be ${PROFILE_BIO_MAX_LENGTH} characters or fewer`
      )
      .optional(),
    /** Creator category type */
    creatorType: creatorTypeSchema.optional(),
    /** Avatar image URL (SSRF-safe, blocks private/internal addresses) */
    avatarUrl: safeHttpUrlSchema.optional(),
    /** Spotify profile URL */
    spotifyUrl: httpUrlSchema.optional(),
    /** Apple Music profile URL */
    appleMusicUrl: httpUrlSchema.optional(),
    /** YouTube channel URL */
    youtubeUrl: httpUrlSchema.optional(),
    /** Profile visibility flag */
    isPublic: z.boolean().optional(),
    /** Marketing opt-out flag */
    marketingOptOut: z.boolean().optional(),
    /** Current location shown on the public profile */
    location: profilePlaceSchema,
    /** Hometown shown separately from current location */
    hometown: profilePlaceSchema,
    /** Dashboard settings */
    settings: settingsSchema.optional(),
    /** Theme preferences */
    theme: themeSchema.optional(),
    /** Venmo handle for tips */
    venmo_handle: venmoHandleSchema.optional(),
    /** Genre tags for the profile */
    genres: z.array(z.string().max(40).trim()).max(3).optional(),
    /** Career highlights for AI-generated playlist pitches */
    careerHighlights: z
      .string()
      .trim()
      .max(2000, 'Career highlights must be 2000 characters or fewer')
      .optional(),
    /** Target Spotify playlists for pitch generation */
    targetPlaylists: targetPlaylistsSchema,
  })
  .superRefine((data, ctx) => {
    if (
      typeof data.location === 'string' &&
      typeof data.hometown === 'string' &&
      data.location.localeCompare(data.hometown, undefined, {
        sensitivity: 'accent',
      }) === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['hometown'],
        message: 'Hometown must be different from your current location',
      });
    }
  })
  .strict();

/**
 * Inferred TypeScript type for profile update payloads.
 */
export type ProfileUpdatePayload = z.infer<typeof profileUpdateSchema>;

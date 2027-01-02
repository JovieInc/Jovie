import { z } from 'zod';

import {
  MUSIC_DEGRADED_REASONS,
  MUSIC_DEGRADED_SOURCES,
} from './degraded-contract';

export const musicResolveSchema = z
  .object({
    kind: z
      .enum(['artist', 'track', 'album'])
      .default('artist')
      .describe(
        'Type of music to look up, for example track. Defaults to artist.'
      ),
    input: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .describe(
        'Artist name, catalog URL, MusicBrainz artist ID, ISRC, UPC or title, for example Get Lucky.'
      ),
    artist: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'Artist credited on a track or album, for example Daft Punk. Required for album title searches.'
      ),
    territory: z
      .string()
      .regex(/^[A-Za-z]{2}$/)
      .optional()
      .describe(
        'Two-letter country code for track or album availability, for example US.'
      ),
  })
  .strict();

const nullableText = z.string().nullable();
export const coreArtistMetadataSchema = z
  .object({
    source: z.literal('musicbrainz'),
    sourceUrl: z.url(),
    disambiguation: nullableText,
    aliases: z.array(z.string()),
    type: nullableText,
    country: nullableText,
    area: nullableText,
    origin: nullableText,
    isnis: z.array(z.string()),
    ipis: z.array(z.string()),
    wikidataIds: z.array(z.string()),
  })
  .strict();

export const musicResolveOutputSchema = z
  .object({
    status: z.enum(['resolved', 'no_match', 'ambiguous', 'upstream_error']),
    kind: z.enum(['artist', 'track', 'album']),
    title: nullableText,
    artist: nullableText,
    isrc: nullableText,
    upc: nullableText,
    mbid: nullableText,
    degraded: z
      .array(
        z
          .object({
            source: z.enum(MUSIC_DEGRADED_SOURCES),
            reason: z.enum(MUSIC_DEGRADED_REASONS),
          })
          .strict()
      )
      .optional(),
    links: z.array(
      z
        .object({
          provider: z.string(),
          url: z.url(),
          provenance: z.string(),
          confidence: z.number().min(0).max(1),
        })
        .strict()
    ),
    candidates: z.array(
      z
        .object({ title: z.string(), artist: nullableText, url: z.url() })
        .strict()
    ),
    confidence: z.number().min(0).max(1),
    provenance: z.record(z.string(), z.string()),
    candidateCount: z.number().int().nonnegative(),
    artistMetadata: coreArtistMetadataSchema.optional(),
  })
  .strict();

/** Shared resolve failures; HTTP status and MCP framing are transport concerns. */
export const musicResolveFailureSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum([
      'BODY_TIMEOUT',
      'CANCELLED',
      'FORBIDDEN',
      'INVALID_BODY',
      'INVALID_INPUT',
      'PAYLOAD_TOO_LARGE',
      'RATE_LIMITED',
      'RATE_LIMIT_UNAVAILABLE',
      'UNSUPPORTED_INPUT',
      'UNSUPPORTED_MEDIA_TYPE',
      'UPSTREAM_FAILURE',
      'UPSTREAM_TIMEOUT',
    ]),
    retryable: z.boolean(),
  }),
});

export const musicResolveResultSchema = z.union([
  musicResolveOutputSchema,
  musicResolveFailureSchema,
]);

export type MusicResolveInput = z.input<typeof musicResolveSchema>;
export type MusicResolveOutput = z.infer<typeof musicResolveOutputSchema>;
export type MusicResolveFailure = z.infer<typeof musicResolveFailureSchema>;
export type MusicResolveResult = z.infer<typeof musicResolveResultSchema>;

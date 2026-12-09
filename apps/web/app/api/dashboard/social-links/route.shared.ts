import { randomUUID } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { and, eq, gt } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { withDbSessionTx } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { dashboardIdempotencyKeys, socialLinks } from '@/lib/db/schema/links';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS, TTL } from '@/lib/http/headers';
import { computeLinkConfidence } from '@/lib/ingestion/confidence';
import { maybeSetProfileAvatarFromLinks } from '@/lib/ingestion/magic-profile-avatar';
import {
  createRateLimitHeaders,
  dashboardLinksLimiter,
} from '@/lib/rate-limit';
import { authorizeRiskyProfileAction } from '@/lib/team/approvals';
import { detectPlatform, normalizeUrl } from '@/lib/utils/platform-detection';
import {
  isSubsUrl,
  normalizeSubsProfile,
} from '@/lib/utils/platform-detection/subs';
import { validateSocialLinkUrl } from '@/lib/utils/url-validation';
import {
  updateSocialLinksSchema as baseUpdateSocialLinksSchema,
  updateLinkStateSchema,
} from '@/lib/validation/schemas';
import { isValidSocialPlatform } from '@/types';
import type { IngestionSourceType, SocialLinkState } from '@/types/db';

const IDEMPOTENCY_KEY_TTL_MS = TTL.IDEMPOTENCY_KEY_MS;

const VERSION_CONFLICT_CODE = 'VERSION_CONFLICT';
const DEFAULT_SOURCE_TYPE: IngestionSourceType = 'manual';

type LinkEvidencePayload = {
  sources: string[];
  signals: string[];
};

type LinkInput = {
  platform: string;
  url: string;
  sortOrder?: number | null;
  isActive?: boolean | null;
  displayText?: string | null;
  state?: SocialLinkState | null;
  confidence?: number | null;
  sourcePlatform?: string | null;
  sourceType?: IngestionSourceType | null;
  evidence?: Partial<LinkEvidencePayload> | null;
  verificationStatus?: 'unverified' | 'pending' | 'verified' | null;
  verificationToken?: string | null;
};

type UpdateSocialLinksData = z.infer<typeof updateSocialLinksSchema>;

export const updateSocialLinksSchema = baseUpdateSocialLinksSchema.superRefine(
  (data, ctx) => {
    if (data.links) {
      data.links.forEach((link, index) => {
        if (!isValidSocialPlatform(link.platform)) {
          ctx.addIssue({
            code: 'custom',
            message: 'Invalid platform',
            path: ['links', index, 'platform'],
          });
        }
      });
    }
  }
);

export const validateUpdateSocialLinksPayload = (
  rawBody: unknown,
  headers: HeadersInit
):
  | { ok: true; data: UpdateSocialLinksData }
  | { ok: false; response: NextResponse } => {
  if (rawBody == null || typeof rawBody !== 'object') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400, headers }
      ),
    };
  }

  const parsed = updateSocialLinksSchema.safeParse(rawBody);
  if (!parsed.success) {
    const hasInvalidPlatform = parsed.error.issues.some(
      issue => issue.message === 'Invalid platform'
    );
    const message = hasInvalidPlatform
      ? 'Invalid platform'
      : 'Invalid request body';
    return {
      ok: false,
      response: NextResponse.json({ error: message }, { status: 400, headers }),
    };
  }

  return { ok: true, data: parsed.data };
};

export async function applyRateLimiting(
  userId: string
): Promise<{ allowed: boolean; headers: HeadersInit }> {
  const result = await dashboardLinksLimiter.limit(userId);
  const headers = createRateLimitHeaders({
    success: result.success,
    limit: result.limit,
    remaining: result.remaining,
    reset: result.reset,
  });

  return { allowed: result.success, headers };
}

export async function checkIdempotencyKey(
  key: string,
  userId: string,
  endpoint: string
): Promise<{ cached: boolean; response?: NextResponse }> {
  if (!key) {
    return { cached: false };
  }

  const [existing] = await db
    .select({
      responseStatus: dashboardIdempotencyKeys.responseStatus,
      responseBody: dashboardIdempotencyKeys.responseBody,
      expiresAt: dashboardIdempotencyKeys.expiresAt,
    })
    .from(dashboardIdempotencyKeys)
    .where(
      and(
        eq(dashboardIdempotencyKeys.key, key),
        eq(dashboardIdempotencyKeys.userId, userId),
        eq(dashboardIdempotencyKeys.endpoint, endpoint),
        gt(dashboardIdempotencyKeys.expiresAt, new Date())
      )
    )
    .limit(1);

  if (existing) {
    return {
      cached: true,
      response: NextResponse.json(existing.responseBody ?? { ok: true }, {
        status: existing.responseStatus,
        headers: NO_STORE_HEADERS,
      }),
    };
  }

  return { cached: false };
}

export async function storeIdempotencyKey(
  key: string,
  userId: string,
  endpoint: string,
  responseStatus: number,
  responseBody: Record<string, unknown>
): Promise<void> {
  if (!key) return;

  try {
    await db
      .insert(dashboardIdempotencyKeys)
      .values({
        key,
        userId,
        endpoint,
        responseStatus,
        responseBody,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_KEY_TTL_MS),
      })
      .onConflictDoNothing();
  } catch (error) {
    captureError('Failed to store idempotency key', error, {
      route: '/api/dashboard/social-links',
      action: 'idempotency',
      userId,
    });
  }
}

export function processLinkValidation(
  links: Array<{ url: string; platform?: string }>
): { ok: true } | { ok: false; error: string } {
  for (const link of links) {
    if (
      (link.platform === 'subs' ||
        isSubsUrl(link.url) ||
        isSubsUrl(normalizeUrl(link.url))) &&
      !normalizeSubsProfile(link.url)
    ) {
      return { ok: false, error: 'Enter a public Subs profile URL.' };
    }
    const validation = validateSocialLinkUrl(link.url);
    if (!validation.valid) {
      return { ok: false, error: validation.error ?? 'Invalid URL' };
    }
  }

  return { ok: true };
}

export function computeLinkVersioning(options: {
  existingVersions: Array<number | null | undefined>;
  expectedVersion?: number;
  headers: HeadersInit;
  conflictMessage: string;
  emptyVersion?: number;
}):
  | { ok: true; currentVersion: number; nextVersion: number }
  | { ok: false; response: NextResponse } {
  const resolvedVersions = options.existingVersions.map(
    version => version ?? 1
  );
  const currentVersion =
    resolvedVersions.length > 0
      ? Math.max(...resolvedVersions)
      : (options.emptyVersion ?? 0);

  if (
    options.expectedVersion !== undefined &&
    currentVersion !== options.expectedVersion
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: options.conflictMessage,
          code: VERSION_CONFLICT_CODE,
          currentVersion,
          expectedVersion: options.expectedVersion,
        },
        { status: 409, headers: options.headers }
      ),
    };
  }

  return { ok: true, currentVersion, nextVersion: currentVersion + 1 };
}

const buildEvidencePayload = (link: LinkInput): LinkEvidencePayload => ({
  sources: link.evidence?.sources ?? [],
  signals: link.evidence?.signals ?? [],
});

const buildVerificationToken = (): string =>
  `jovie-verify=${randomUUID().replaceAll('-', '')}`;

const scoreLinkConfidence = (
  link: LinkInput,
  normalizedUrl: string,
  evidence: LinkEvidencePayload,
  usernameNormalized: string | null
): { state: SocialLinkState; confidence: string } => {
  const scored = computeLinkConfidence({
    sourceType: link.sourceType ?? DEFAULT_SOURCE_TYPE,
    signals: evidence.signals,
    sources: [...evidence.sources, 'dashboard'],
    usernameNormalized,
    url: normalizedUrl,
    existingConfidence:
      typeof link.confidence === 'number' ? link.confidence : null,
  });

  const state =
    link.state ?? (link.isActive === false ? 'suggested' : scored.state);

  const confidence =
    typeof link.confidence === 'number'
      ? Number(link.confidence.toFixed(2))
      : scored.confidence;

  return { state, confidence: confidence.toFixed(2) };
};

export const buildSocialLinksInsertPayload = (
  links: LinkInput[],
  profileId: string,
  usernameNormalized: string | null,
  nextVersion: number,
  options?: { supportsVerification?: boolean }
): { payload: Array<typeof socialLinks.$inferInsert>; linkUrls: string[] } => {
  const supportsVerification = options?.supportsVerification ?? true;
  const payload = links.map((link, index) => {
    const detected = detectPlatform(link.url);
    const normalizedUrl = detected.normalizedUrl;
    const evidence = buildEvidencePayload(link);
    const scored = scoreLinkConfidence(
      link,
      normalizedUrl,
      evidence,
      usernameNormalized
    );

    const isSubs = detected.platform.id === 'subs';
    const isWebsite = !isSubs && link.platform === 'website';
    const verificationFields = supportsVerification
      ? {
          verificationToken: isWebsite
            ? (link.verificationToken ?? buildVerificationToken())
            : null,
          verificationStatus: isWebsite
            ? (link.verificationStatus ?? 'pending')
            : 'unverified',
        }
      : {};

    return {
      creatorProfileId: profileId,
      platform: isSubs ? detected.platform.id : link.platform,
      platformType: isSubs
        ? detected.platform.category
        : detected.platform.icon,
      url: normalizedUrl,
      sortOrder: link.sortOrder ?? index,
      state: scored.state,
      isActive: scored.state === 'active',
      confidence: scored.confidence,
      sourcePlatform: link.sourcePlatform,
      sourceType: link.sourceType ?? DEFAULT_SOURCE_TYPE,
      evidence: {
        ...evidence,
        sources: Array.from(new Set(evidence.sources)),
        signals: Array.from(new Set(evidence.signals)),
      },
      displayText: link.displayText || null,
      ...verificationFields,
      version: nextVersion,
    };
  });

  return { payload, linkUrls: payload.map(link => link.url) };
};

export const enqueueProfileEnrichment = async (options: {
  links: string[];
  profileId: string;
  clerkUserId: string;
  userId: string | null;
  avatarUrl: string | null;
  avatarLockedByUser: boolean | null;
}) => {
  if (options.links.length === 0) return;

  try {
    await maybeSetProfileAvatarFromLinks({
      db,
      clerkUserId: options.clerkUserId,
      profileId: options.profileId,
      userId: options.userId,
      currentAvatarUrl: options.avatarUrl,
      avatarLockedByUser: options.avatarLockedByUser,
      links: options.links,
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { operation: 'profile_enrichment' },
      extra: {
        profileId: options.profileId,
        clerkUserId: options.clerkUserId,
      },
    });
  }
};

export const validateLinkStatePayload = (
  rawBody: unknown,
  headers: HeadersInit
):
  | { ok: true; data: z.infer<typeof updateLinkStateSchema> }
  | { ok: false; response: NextResponse } => {
  if (rawBody == null || typeof rawBody !== 'object') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400, headers }
      ),
    };
  }

  const parsed = updateLinkStateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400, headers }
      ),
    };
  }

  const { profileId, linkId, action } = parsed.data;
  if (!profileId || !linkId || !action) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Profile ID, Link ID, and action are required' },
        { status: 400, headers }
      ),
    };
  }

  return { ok: true, data: parsed.data };
};

/**
 * Enforce the least-privilege team policy (JOV-6601) on link mutations.
 *
 * Owners mutate directly. Managers/assistants need a consumed owner approval;
 * everyone else is denied. Returns a 403 response when the action may not
 * proceed, or null when it may.
 */
export async function enforceLinksMutationAccess(
  tx: Parameters<Parameters<typeof withDbSessionTx>[0]>[0],
  profileId: string,
  appUserId: string,
  headers: HeadersInit
): Promise<NextResponse | null> {
  const authz = await authorizeRiskyProfileAction(tx, {
    appUserId,
    profileId,
    action: 'links.mutate',
  });
  if (authz.status === 'allowed') return null;
  return NextResponse.json(
    {
      error:
        authz.status === 'requires_approval'
          ? 'This action requires owner approval.'
          : 'You do not have permission to modify links for this profile.',
      code:
        authz.status === 'requires_approval'
          ? 'owner_approval_required'
          : 'forbidden',
    },
    { status: 403, headers }
  );
}

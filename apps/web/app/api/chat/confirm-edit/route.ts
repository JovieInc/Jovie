import * as Sentry from '@sentry/nextjs';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveBioText } from '@/lib/ai/tools/bio-text';
import { isMalformedUntrustedSourceFence } from '@/lib/ai/tools/untrusted-source-fence';
import { getCachedAuth } from '@/lib/auth/cached';
import { chatToolSchema } from '@/lib/chat/strict-schema';
import { db } from '@/lib/db';
import { chatAuditLog } from '@/lib/db/schema/chat';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { applyProfileUpdate } from '@/lib/domain/profile';
import { NO_CACHE_HEADERS } from '@/lib/http/headers';
import { getClientIP } from '@/lib/rate-limit';
import { logger } from '@/lib/utils/logger';

/**
 * Schema for validating the edit request body
 */
const confirmEditSchema = chatToolSchema({
  profileId: z.string().uuid(),
  field: z.enum(['displayName', 'bio']),
  newValue: z.string(),
  /** The value the artist saw as current on the card, for the stale check. */
  expectedValue: z.string().nullable().optional(),
  conversationId: z.string().uuid().optional(),
  messageId: z.string().uuid().optional(),
});

/**
 * POST /api/chat/confirm-edit
 *
 * Applies a confirmed profile edit from the chat interface.
 * Validates ownership, applies the change, and logs to audit table.
 */
export async function POST(req: Request) {
  // Auth check
  const { userId } = await getCachedAuth();
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: NO_CACHE_HEADERS }
    );
  }

  // Parse and validate request body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body' },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  const parseResult = confirmEditSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: 'Invalid request', details: parseResult.error.flatten() },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  const {
    profileId,
    field,
    newValue,
    expectedValue,
    conversationId,
    messageId,
  } = parseResult.data;

  if (field === 'bio' && isMalformedUntrustedSourceFence(newValue)) {
    return NextResponse.json(
      { error: 'Invalid untrusted source boundary' },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  try {
    // Fetch the profile and verify ownership
    const profile = await db.query.creatorProfiles.findFirst({
      where: eq(creatorProfiles.id, profileId),
      columns: {
        id: true,
        userId: true,
        displayName: true,
        bio: true,
        username: true,
        isPublic: true,
        profileEditVersion: true,
      },
    });

    if (!profile) {
      return NextResponse.json(
        { error: 'Profile not found' },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    if (profile.userId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized - not your profile' },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }

    const sanitizedValue =
      field === 'bio' ? resolveBioText(newValue) : newValue;

    // Get the old value for audit logging
    const oldValue = profile[field];
    // An artist without a display name reads their handle on the card.
    const shownValue =
      field === 'displayName' ? (oldValue ?? profile.username) : oldValue;

    // A retry, or the same card on another device: it is already saved, so
    // return the receipt without a second edit or audit row.
    if ((oldValue ?? '') === sanitizedValue) {
      return NextResponse.json(
        {
          success: true,
          field,
          newValue: sanitizedValue,
          isPublic: profile.isPublic === true,
        },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // The value changed after this draft was written. Never overwrite a newer
    // edit the artist has not seen: hand it back for a fresh decision.
    if (
      expectedValue !== undefined &&
      (expectedValue ?? '') !== (shownValue ?? '')
    ) {
      return NextResponse.json(
        {
          error: 'This changed after the draft was written',
          code: 'STALE_PROPOSAL',
          currentValue: shownValue,
        },
        { status: 409, headers: NO_CACHE_HEADERS }
      );
    }

    // Apply the update through the same domain function as the settings form:
    // field validation, profileEditVersion bump, Clerk name sync, caches.
    const applied = await applyProfileUpdate({
      appUserId: userId,
      profileId,
      updates: { [field]: sanitizedValue },
      // Closes the gap between the read above and this write.
      expectedVersion: profile.profileEditVersion ?? 1,
    });
    if (!applied.ok) return applied.response;

    // Log to audit table with full traceability
    const ipAddress = getClientIP(req);
    const userAgent = req.headers.get('user-agent');

    // The edit is live by now. A failed audit row is ours to repair and must
    // not tell the artist the save failed.
    try {
      await db.insert(chatAuditLog).values({
        userId,
        creatorProfileId: profileId,
        conversationId: conversationId ?? null,
        messageId: messageId ?? null,
        action: 'profile_edit',
        field,
        previousValue: JSON.stringify(oldValue),
        newValue: JSON.stringify(sanitizedValue),
        ipAddress: ipAddress ?? null,
        userAgent: userAgent ?? null,
      });
    } catch (error) {
      logger.error('[confirm-edit] Edit saved, audit row failed:', error);
      Sentry.captureException(error, {
        tags: { feature: 'ai-chat', operation: 'confirm-edit-audit' },
        extra: { userId, profileId, field, conversationId, messageId },
      });
    }

    return NextResponse.json(
      {
        success: true,
        field,
        newValue: sanitizedValue,
        // A rename can take a page private, so report the saved row.
        isPublic: (applied.profile.isPublic ?? profile.isPublic) === true,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error) {
    logger.error('[confirm-edit] Error applying edit:', error);
    Sentry.captureException(error, {
      tags: { feature: 'ai-chat', operation: 'confirm-edit' },
      extra: { userId, profileId, field },
    });
    return NextResponse.json(
      { error: 'Failed to apply edit' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

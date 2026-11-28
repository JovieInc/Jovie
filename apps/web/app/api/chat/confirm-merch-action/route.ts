import * as Sentry from '@sentry/nextjs';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCachedAuth } from '@/lib/auth/cached';
import { chatToolSchema } from '@/lib/chat/strict-schema';
import { db } from '@/lib/db';
import { chatAuditLog } from '@/lib/db/schema/chat';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { NO_CACHE_HEADERS } from '@/lib/http/headers';
import { confirmMerchCardRights } from '@/lib/merch/publish-gate';
import {
  assertCanManageMerchProfile,
  getMerchProductOptions,
  publicMerchUrl,
  publishMerchCard,
  selectMerchDesign,
  updateMerchCardStatus,
} from '@/lib/merch/service';
import { getClientIP } from '@/lib/rate-limit';
import { logger } from '@/lib/utils/logger';

const confirmMerchStatusActionSchema = chatToolSchema({
  profileId: z.string().uuid(),
  merchCardId: z.string().uuid(),
  action: z.enum(['publish', 'archive', 'unpause', 'pause']),
});

const confirmMerchSelectSchema = chatToolSchema({
  profileId: z.string().uuid(),
  generationId: z.string().uuid(),
  optionId: z.string().uuid(),
  optionNumber: z.number().int().min(1).max(4),
  catalogProductId: z.number().int().positive(),
  action: z.literal('select'),
});

const confirmMerchProductsSchema = chatToolSchema({
  profileId: z.string().uuid(),
  generationId: z.string().uuid(),
  optionId: z.string().uuid(),
  optionNumber: z.number().int().min(1).max(4),
  action: z.literal('products'),
});

const confirmMerchCreateSchema = chatToolSchema({
  profileId: z.string().uuid(),
  generationId: z.string().uuid(),
  optionId: z.string().uuid(),
  optionNumber: z.number().int().min(1).max(4),
  action: z.literal('create'),
});

const confirmMerchRightsSchema = chatToolSchema({
  profileId: z.string().uuid(),
  merchCardId: z.string().uuid(),
  action: z.literal('confirm_rights'),
});

const confirmMerchActionSchema = z.union([
  confirmMerchRightsSchema,
  confirmMerchSelectSchema,
  confirmMerchProductsSchema,
  confirmMerchCreateSchema,
  confirmMerchStatusActionSchema,
]);

const AUDIT_ACTION_BY_CONFIRM = {
  select: 'select_merch',
  publish: 'publish_merch',
  archive: 'archive_merch',
  unpause: 'unpause_merch',
  pause: 'pause_merch',
} as const;

export async function POST(req: Request) {
  const { userId } = await getCachedAuth();
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: NO_CACHE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body' },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  const parseResult = confirmMerchActionSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: 'Invalid request', details: parseResult.error.flatten() },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  const { profileId, action } = parseResult.data;

  try {
    const profile = await db.query.creatorProfiles.findFirst({
      where: eq(creatorProfiles.id, profileId),
      columns: { id: true, userId: true, usernameNormalized: true },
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

    if (action === 'products') {
      const products = await getMerchProductOptions({
        generationId: parseResult.data.generationId,
        clerkUserId: userId,
        profileId,
        optionId: parseResult.data.optionId,
        optionNumber: parseResult.data.optionNumber,
      });
      return NextResponse.json(
        { success: true, products },
        { headers: NO_CACHE_HEADERS }
      );
    }

    if (action === 'confirm_rights') {
      // Only the artist's own press of the confirm button reaches here; the
      // model never calls this action.
      await assertCanManageMerchProfile(profileId, userId);
      const result = await confirmMerchCardRights({
        cardId: parseResult.data.merchCardId,
        profileId,
        clerkUserId: userId,
      });
      await db.insert(chatAuditLog).values({
        userId,
        creatorProfileId: profileId,
        action: 'confirm_merch_rights',
        field: 'merch_rights',
        previousValue: null,
        newValue: JSON.stringify({
          merchCardId: result.merchCardId,
          publishEligible: result.publishEligible,
        }),
        ipAddress: getClientIP(req) ?? null,
        userAgent: req.headers.get('user-agent') ?? null,
      });
      return NextResponse.json(
        { success: true, ...result },
        { headers: NO_CACHE_HEADERS }
      );
    }

    if (action === 'select' || action === 'create') {
      const result = await selectMerchDesign({
        generationId: parseResult.data.generationId,
        clerkUserId: userId,
        profileId,
        optionId: parseResult.data.optionId,
        optionNumber: parseResult.data.optionNumber,
        catalogProductId:
          action === 'select' ? parseResult.data.catalogProductId : undefined,
        publish: action === 'create',
      });

      if (!result.product) {
        throw new Error('Selected merch product state unavailable');
      }

      const ipAddress = getClientIP(req);
      const userAgent = req.headers.get('user-agent');

      await db.insert(chatAuditLog).values({
        userId,
        creatorProfileId: profileId,
        action: AUDIT_ACTION_BY_CONFIRM.select,
        field: 'merch_selection',
        previousValue: null,
        newValue: JSON.stringify({
          merchCardId: result.merchCardId,
          selectedOptionId: result.selectedOptionId,
          catalogProductId:
            'catalogProductId' in parseResult.data
              ? parseResult.data.catalogProductId
              : undefined,
          status: result.status,
        }),
        ipAddress: ipAddress ?? null,
        userAgent: userAgent ?? null,
      });

      return NextResponse.json(result, { headers: NO_CACHE_HEADERS });
    }

    const { merchCardId } = parseResult.data;
    const card =
      action === 'publish'
        ? await publishMerchCard({
            cardId: merchCardId,
            profileId,
            clerkUserId: userId,
          })
        : await updateMerchCardStatus({
            cardId: merchCardId,
            profileId,
            clerkUserId: userId,
            status:
              action === 'archive'
                ? 'archived'
                : action === 'pause'
                  ? 'paused'
                  : 'live',
          });

    const ipAddress = getClientIP(req);
    const userAgent = req.headers.get('user-agent');

    await db.insert(chatAuditLog).values({
      userId,
      creatorProfileId: profileId,
      action: AUDIT_ACTION_BY_CONFIRM[action],
      field: 'merch_status',
      previousValue: null,
      newValue: JSON.stringify({
        merchCardId: card.id,
        status: card.status,
        title: card.title,
        publicUrl:
          action === 'publish' && card.status === 'live'
            ? publicMerchUrl(profile.usernameNormalized, card.id)
            : null,
      }),
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ?? null,
    });

    return NextResponse.json(
      {
        success: true,
        merchCardId: card.id,
        status: card.status,
        title: card.title,
        publicUrl:
          action === 'publish' && card.status === 'live'
            ? publicMerchUrl(profile.usernameNormalized, card.id)
            : null,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error) {
    logger.error('[confirm-merch-action] Error applying merch action:', error);
    Sentry.captureException(error, {
      tags: { feature: 'ai-chat', operation: 'confirm-merch-action' },
      extra: {
        userId,
        profileId,
        action,
        merchCardId:
          'merchCardId' in parseResult.data
            ? parseResult.data.merchCardId
            : undefined,
        generationId:
          'generationId' in parseResult.data
            ? parseResult.data.generationId
            : undefined,
      },
    });
    return NextResponse.json(
      { error: 'Failed to apply merch action' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

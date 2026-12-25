/**
 * Fire a Facebook CAPI "Subscribe" event when a fan confirms their notification subscription.
 *
 * This runs server-side and is called non-blocking (via `void`) from the subscribe
 * and verify-email-otp domain handlers. The hashed email improves Facebook's match
 * rate from ~30% to ~70%+, enabling better exclusion audiences for retargeting.
 */

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorPixels } from '@/lib/db/schema/pixels';
import { getCreatorEntitlements } from '@/lib/entitlements/creator-plan';
import { env } from '@/lib/env-server';
import { logger } from '@/lib/utils/logger';
import { decryptPII } from '@/lib/utils/pii-encryption';
import { forwardToFacebook } from './forwarding/facebook';
import { isJovieMetaProfile } from './forwarding/jovie-meta-profile';
import type { NormalizedEvent, PlatformConfig } from './forwarding/types';
import { profileHasYoungAudienceSuppress } from './forwarding/young-audience-suppress';

interface FireSubscribeEventOptions {
  creatorProfileId: string;
  email?: string;
  phone?: string;
  ipAddress?: string;
  userAgent?: string;
  sourceUrl?: string;
}

/**
 * SHA-256 hash a string per Facebook's spec: lowercase, trim, hex-encoded.
 */
async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input.toLowerCase().trim());
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Fire a CAPI Subscribe event to the creator's Facebook pixel and, for pages
 * Jovie owns, Jovie's marketing pixel. Non-blocking — errors are logged but never thrown.
 */
export async function fireSubscribeCAPIEvent(
  opts: FireSubscribeEventOptions
): Promise<void> {
  try {
    if (await profileHasYoungAudienceSuppress(opts.creatorProfileId)) {
      logger.info('[CAPI Subscribe] Suppressed for young-audience profile', {
        profileId: opts.creatorProfileId,
      });
      return;
    }

    const [hashedEmail, hashedPhone] = await Promise.all([
      opts.email ? sha256Hex(opts.email) : undefined,
      opts.phone ? sha256Hex(opts.phone) : undefined,
    ]);

    const normalizedEvent: NormalizedEvent = {
      eventId: `sub_${opts.creatorProfileId}_${Date.now()}`,
      eventType: 'subscribe',
      eventTime: Math.floor(Date.now() / 1000),
      sourceUrl: opts.sourceUrl || '',
      clientIp: opts.ipAddress,
      ipHash: '', // Not needed for direct CAPI calls
      userAgent: opts.userAgent,
      hashedEmail,
      hashedPhone,
    };

    // Collect all pixel configs to forward to
    const pixelConfigs: Array<{ config: PlatformConfig; label: string }> = [];

    // 1. Creator's own Facebook pixel (only if effective entitlements allow it)
    const { entitlements } = await getCreatorEntitlements(
      opts.creatorProfileId
    );
    const [creatorPixelsConfig] = entitlements.booleans.canAccessAdPixels
      ? await db
          .select()
          .from(creatorPixels)
          .where(eq(creatorPixels.profileId, opts.creatorProfileId))
          .limit(1)
      : [];

    if (
      creatorPixelsConfig?.facebookPixelId &&
      creatorPixelsConfig.facebookAccessToken &&
      creatorPixelsConfig.facebookEnabled
    ) {
      const decryptedToken = decryptPII(
        creatorPixelsConfig.facebookAccessToken
      );
      if (decryptedToken) {
        pixelConfigs.push({
          config: {
            pixelId: creatorPixelsConfig.facebookPixelId,
            accessToken: decryptedToken,
            enabled: true,
          },
          label: 'creator',
        });
      }
    }

    // 2. Jovie's own marketing pixel (only for pages Jovie owns)
    if (
      env.JOVIE_FACEBOOK_PIXEL_ID &&
      env.JOVIE_FACEBOOK_ACCESS_TOKEN &&
      (await isJovieMetaProfile(opts.creatorProfileId))
    ) {
      pixelConfigs.push({
        config: {
          pixelId: env.JOVIE_FACEBOOK_PIXEL_ID,
          accessToken: env.JOVIE_FACEBOOK_ACCESS_TOKEN,
          enabled: true,
        },
        label: 'jovie',
      });
    }

    if (pixelConfigs.length === 0) {
      return;
    }

    // Fire all in parallel, non-blocking
    const results = await Promise.allSettled(
      pixelConfigs.map(({ config, label }) =>
        forwardToFacebook(normalizedEvent, config).then(result => {
          if (!result.success) {
            logger.error(`[CAPI Subscribe] ${label} forward failed`, {
              error: result.error,
              profileId: opts.creatorProfileId,
            });
          }
          return result;
        })
      )
    );

    const successCount = results.filter(
      r => r.status === 'fulfilled' && r.value.success
    ).length;

    if (successCount > 0) {
      logger.info('[CAPI Subscribe] Event sent', {
        profileId: opts.creatorProfileId,
        pixelCount: pixelConfigs.length,
        successCount,
      });
    }
  } catch (error) {
    // Never let tracking errors propagate — subscribe must always succeed
    logger.error('[CAPI Subscribe] Unexpected error', {
      error,
      profileId: opts.creatorProfileId,
    });
  }
}

import 'server-only';

import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  type MerchCard,
  merchCards,
  merchDesignOptions,
} from '@/lib/db/schema/merch';
import { merchNeedsRightsCheck } from './concept-contract';
import { readOptionMockupStatus } from './generation-contract';
import { isPrintfulMockupUrl } from './mockup-urls';
import {
  confirmMerchRightsForCard,
  type MerchRightsCheckState,
  NO_MERCH_RIGHTS_SOURCE,
  readMerchRightsCheckState,
  readMerchRightsCheckStateForCard,
} from './rights-check';
import { getMerchCardPublishBlockers } from './safety';
import type { MerchSource } from './source-candidates';

/**
 * What every publish entry point (select-with-publish, publishMerchCard,
 * status → live, details → live) checks before a card goes live: the selected
 * option's quality review, and the artist's rights check for its source.
 */
export interface MerchPublishContext {
  readonly qualityReview: Record<string, unknown> | null;
  readonly rightsCheckCleared: boolean;
}

export function validateMerchCardForPublishing(
  card: MerchCard,
  context: MerchPublishContext
): void {
  const reasons = getMerchCardPublishBlockers(
    card,
    context.qualityReview,
    context.rightsCheckCleared
  );
  if (reasons.length > 0) {
    throw new Error(`Merch card cannot be published: ${reasons.join(' ')}`);
  }
}

/** Rights state for a design option, read only when its review needs one. */
export async function readMerchRightsForOption(
  option: {
    readonly creatorProfileId: string;
    readonly qualityReview: Record<string, unknown> | null;
  },
  source: MerchSource | null | undefined
): Promise<MerchRightsCheckState> {
  if (!merchNeedsRightsCheck(option.qualityReview)) {
    return NO_MERCH_RIGHTS_SOURCE;
  }
  return readMerchRightsCheckState({
    creatorProfileId: option.creatorProfileId,
    source,
  });
}

export function resolveOptionPublishReview(option: {
  readonly qualityReview: Record<string, unknown> | null;
  readonly mockupUrls: readonly string[];
}) {
  if (
    readOptionMockupStatus(option.qualityReview) === 'mockup_ready' &&
    !option.mockupUrls.some(isPrintfulMockupUrl)
  ) {
    return { ...option.qualityReview, mockupStatus: 'mockup_failed' };
  }
  return option.qualityReview;
}

export async function readSelectedOptionPublishContext(
  card: Pick<MerchCard, 'selectedDesignOptionId' | 'creatorProfileId'>
): Promise<MerchPublishContext> {
  if (!card.selectedDesignOptionId) {
    return { qualityReview: null, rightsCheckCleared: false };
  }
  const [option] = await db
    .select({
      qualityReview: merchDesignOptions.qualityReview,
      mockupUrls: merchDesignOptions.mockupUrls,
    })
    .from(merchDesignOptions)
    .where(eq(merchDesignOptions.id, card.selectedDesignOptionId))
    .limit(1);
  const qualityReview = option ? resolveOptionPublishReview(option) : null;
  return {
    qualityReview,
    rightsCheckCleared: merchNeedsRightsCheck(qualityReview)
      ? (await readMerchRightsCheckStateForCard(card)).cleared
      : false,
  };
}

/**
 * The artist's own confirm of the rights check for the release behind a draft
 * card. The caller must already have verified that this Clerk user manages
 * the profile. Returns what still blocks publishing afterwards, so the chat
 * card can enable Publish in place; publishing itself re-checks everything.
 */
export async function confirmMerchCardRights(params: {
  readonly cardId: string;
  readonly profileId: string;
  readonly clerkUserId: string;
}): Promise<{
  readonly merchCardId: string;
  readonly rightsConfirmed: true;
  readonly publishBlockedReasons: readonly string[];
  readonly publishEligible: boolean;
}> {
  await confirmMerchRightsForCard(params);
  const [card] = await db
    .select()
    .from(merchCards)
    .where(
      and(
        eq(merchCards.id, params.cardId),
        eq(merchCards.creatorProfileId, params.profileId)
      )
    )
    .limit(1);
  if (!card) throw new Error('Merch card not found');
  const context = await readSelectedOptionPublishContext(card);
  const reasons = getMerchCardPublishBlockers(
    card,
    context.qualityReview,
    context.rightsCheckCleared
  );
  return {
    merchCardId: card.id,
    rightsConfirmed: true,
    publishBlockedReasons: reasons,
    publishEligible: reasons.length === 0,
  };
}

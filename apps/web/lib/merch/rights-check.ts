import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  merchCards,
  merchDesignOptions,
  merchGenerationBatches,
} from '@/lib/db/schema/merch';
import { merchRightsChecks } from '@/lib/db/schema/merch-rights';
import type { MerchSource } from './source-candidates';

/**
 * The merch rights check (T3, Nov 28): concept-reviewed merch can go on sale
 * only after the artist confirms, in their own action, that they own or
 * control the rights to sell merch from the release it was made from. The
 * check is separate from concept review, kept per source, and never set by a
 * model or an agent: only the artist's own confirm button writes it.
 */
export const MERCH_RIGHTS_ATTESTATION_VERSION = 'merch-rights/v1';

function normalized(value: string): string {
  return value.trim().replaceAll(/\s+/g, ' ').toLocaleLowerCase();
}

export function merchRightsSourceKey(source: MerchSource): string {
  if (source.assetId) return `library_asset:${source.assetId}`;
  return `${source.sourceType ?? 'unknown'}:${normalized(source.sourceText)}`;
}

export function merchRightsReleaseTitle(source: MerchSource): string {
  // Older batch JSON may lack provenanceTitle; fall back to the phrase itself.
  return source.provenanceTitle?.trim() || source.sourceText.trim();
}

/** The exact words the artist confirms; stored verbatim as the receipt. */
export function merchRightsAttestation(source: MerchSource): string {
  return `I own or control the rights to sell merch made from “${merchRightsReleaseTitle(source)}”, including its title and any artwork on the design, and I let Jovie print and sell it for me.`;
}

export interface MerchRightsCheckState {
  /** The source the selected design was made from, if one was recorded. */
  readonly source: MerchSource | null;
  readonly cleared: boolean;
  readonly releaseTitle: string | null;
  readonly attestation: string | null;
}

export const NO_MERCH_RIGHTS_SOURCE: MerchRightsCheckState = {
  source: null,
  cleared: false,
  releaseTitle: null,
  attestation: null,
};

export async function readMerchRightsCheckState(params: {
  readonly creatorProfileId: string;
  readonly source: MerchSource | null | undefined;
}): Promise<MerchRightsCheckState> {
  const { source } = params;
  if (!source?.sourceText?.trim()) return NO_MERCH_RIGHTS_SOURCE;
  const [active] = await db
    .select({ id: merchRightsChecks.id })
    .from(merchRightsChecks)
    .where(
      and(
        eq(merchRightsChecks.creatorProfileId, params.creatorProfileId),
        eq(merchRightsChecks.sourceKey, merchRightsSourceKey(source)),
        isNull(merchRightsChecks.revokedAt)
      )
    )
    .limit(1);
  return {
    source,
    cleared: Boolean(active),
    releaseTitle: merchRightsReleaseTitle(source),
    attestation: merchRightsAttestation(source),
  };
}

export async function readMerchSourceForGeneration(
  generationBatchId: string
): Promise<MerchSource | null> {
  const [batch] = await db
    .select({ artistBrief: merchGenerationBatches.artistBrief })
    .from(merchGenerationBatches)
    .where(eq(merchGenerationBatches.id, generationBatchId))
    .limit(1);
  return batch?.artistBrief.source ?? null;
}

/** Rights state for a card's selected design, scoped to its own profile. */
export async function readMerchRightsCheckStateForCard(card: {
  readonly creatorProfileId: string;
  readonly selectedDesignOptionId: string | null;
}): Promise<MerchRightsCheckState> {
  if (!card.selectedDesignOptionId) return NO_MERCH_RIGHTS_SOURCE;
  const [option] = await db
    .select({
      generationBatchId: merchDesignOptions.generationBatchId,
      creatorProfileId: merchDesignOptions.creatorProfileId,
    })
    .from(merchDesignOptions)
    .where(eq(merchDesignOptions.id, card.selectedDesignOptionId))
    .limit(1);
  if (!option || option.creatorProfileId !== card.creatorProfileId) {
    return NO_MERCH_RIGHTS_SOURCE;
  }
  return readMerchRightsCheckState({
    creatorProfileId: card.creatorProfileId,
    source: await readMerchSourceForGeneration(option.generationBatchId),
  });
}

/**
 * Record the artist's rights check for the release behind a draft card. The
 * caller must already have verified that this Clerk user manages the profile.
 */
export async function confirmMerchRightsForCard(params: {
  readonly cardId: string;
  readonly profileId: string;
  readonly clerkUserId: string;
}): Promise<MerchRightsCheckState> {
  const [card] = await db
    .select({
      creatorProfileId: merchCards.creatorProfileId,
      selectedDesignOptionId: merchCards.selectedDesignOptionId,
    })
    .from(merchCards)
    .where(
      and(
        eq(merchCards.id, params.cardId),
        eq(merchCards.creatorProfileId, params.profileId)
      )
    )
    .limit(1);
  if (!card) throw new Error('Merch card not found');
  const state = await readMerchRightsCheckStateForCard(card);
  if (!state.source || !state.attestation) {
    throw new Error(
      'This design has no recorded release, so its rights cannot be confirmed. Create a new design from a release in your catalog.'
    );
  }
  if (state.cleared) return state;
  await db
    .insert(merchRightsChecks)
    .values({
      creatorProfileId: params.profileId,
      sourceKey: merchRightsSourceKey(state.source),
      sourceType: state.source.sourceType,
      sourceText: state.source.sourceText,
      provenanceTitle: merchRightsReleaseTitle(state.source),
      attestationVersion: MERCH_RIGHTS_ATTESTATION_VERSION,
      attestationText: state.attestation,
      confirmedByClerkUserId: params.clerkUserId,
    })
    // merch_rights_checks_active_source_unique: a concurrent confirm is a no-op.
    .onConflictDoNothing();
  return { ...state, cleared: true };
}

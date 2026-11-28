import 'server-only';

/**
 * Phase-A merch design generation — THE canonical generation pipeline for
 * chat-driven merch (JOV-4743, see `@/lib/merch/generation-contract`).
 *
 * Every chat tool entry point (`createMerch`, `previewMerchOptions`) must call
 * `generateMerchDesigns` so the versioned prompt/content contract (verified
 * source + no-person rules), the qualityReview evidence payload, and the
 * publish blockers apply identically everywhere.
 *
 * Generates N illustrated, transparent (alpha) print graphics for the artist via
 * the multi-model graphic engine, composites each onto the product garment so
 * the merch card shows the design (not a blank shirt), persists each as a
 * merchDesignOption bound to the default product, and returns the carousel
 * result the chat renders.
 *
 * Printful photorealistic mockups are attached asynchronously after return.
 *
 * @see @/lib/merch/graphic-engine — the alpha graphic generator
 * @see @/lib/merch/mockup-engine — instant garment compositing
 * @see @/lib/merch/service — selectMerchDesign (Phase B entry)
 */

import { createHash, randomUUID } from 'node:crypto';
import { desc, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  type MerchArtistBrief,
  merchCards,
  merchDesignOptions,
  merchGenerationBatches,
} from '@/lib/db/schema/merch';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { logger } from '@/lib/utils/logger';
import { resolveMerchCatalogSelection } from './catalog';
import {
  canRenderMerchConcept,
  resolveMerchConceptCount,
} from './concept-review';
import { getMerchConceptFeedback } from './concept-review-store';
import {
  MERCH_CONTENT_CONTRACT_VERSION,
  MERCH_PERSON_CONTENT_PUBLISH_BLOCKER,
  type MerchContentReview,
  MerchPersonContentRejectedError,
  stampMerchContentReview,
} from './content-contract';
import {
  evaluateMerchCandidateReadiness,
  reviewMerchContent,
} from './content-review';
import { MERCH_DEFAULT_PRINTFUL_PRODUCT } from './default-catalog';
import {
  MERCH_DESIGN_STRATEGIES,
  type MerchDesignStrategy,
  strategiesForPhraseTier,
} from './design-strategies';
import { renderFashionPrint } from './fashion-print';
import { persistMerchConceptPlan } from './generation-concepts';
import {
  MERCH_CANONICAL_PIPELINE_ID,
  MERCH_GENERATION_CONTRACT_VERSION,
  type MerchGenerationReceipt,
} from './generation-contract';
import {
  buildMerchGenerationFailureSummary,
  captureMerchCatalogFallback,
  captureMerchGenerationFailureOutcome,
  classifyMerchGenerationFailure,
  type MerchGenerationFailureClass,
  type MerchGenerationStage,
} from './generation-failures';
import { persistUnrenderedMerchOption } from './generation-quarantine';
import {
  logMerchGenerationReceipt,
  schedulePrintfulMockupEnrichment,
} from './generation-receipts';
import { generatePrintGraphic } from './graphic-engine';
import { createGeneratedMerchArtwork } from './mockup-engine';
import { assessMerchPhrase, type MerchPhraseTier } from './phrase-wearability';
import {
  buildMerchPricingSnapshot,
  calculateRecommendedSalePriceCents,
  formatMerchMoney,
  MERCH_DEFAULT_MARGIN_PRESET,
  MERCH_DEFAULT_PRINTFUL_PRODUCT_COST_CENTS,
} from './pricing';
import { getMerchFashionReference } from './reference-library';
import {
  type MerchSource,
  requiresAssetPreservingRender,
} from './source-candidates';
import type { MerchDesignCarouselResult, MerchDesignPreview } from './types';

const DEFAULT_DESIGN_COUNT = 3;

/**
 * Starts independent generation prerequisites together so rendering is not
 * delayed by unrelated profile, catalog, and preference reads.
 */
export async function resolveMerchGenerationPrerequisites<
  TArtistName,
  TCatalog,
  TModelWeights,
>(tasks: {
  readonly artistName: () => Promise<TArtistName>;
  readonly catalog: () => Promise<TCatalog>;
  readonly modelWeights: () => Promise<TModelWeights>;
}): Promise<{
  readonly artistName: TArtistName;
  readonly catalog: TCatalog;
  readonly modelWeights: TModelWeights;
}> {
  const [artistName, catalog, modelWeights] = await Promise.all([
    tasks.artistName(),
    tasks.catalog(),
    tasks.modelWeights(),
  ]);
  return { artistName, catalog, modelWeights };
}

export { MERCH_DESIGN_STRATEGIES, type MerchDesignStrategy };

function normalizedStrategyLabel(value: string): string {
  return value.trim().toLocaleLowerCase();
}

/**
 * Picks the fashion strategies for one batch. Only looks the phrase can carry
 * are eligible (a support-tier phrase never gets a hero-only look like the
 * souvenir script), and the artist's recent picks go last so each batch shows
 * them something new.
 */
export function selectMerchDesignStrategies(
  count: number,
  recentSelectedLabels: readonly string[] = [],
  phraseTier: MerchPhraseTier = 'hero'
): readonly MerchDesignStrategy[] {
  const pool = strategiesForPhraseTier(phraseTier);
  const recent = new Set(recentSelectedLabels.map(normalizedStrategyLabel));
  const fresh = pool.filter(
    strategy => !recent.has(normalizedStrategyLabel(strategy.label))
  );
  const candidates =
    fresh.length >= count
      ? fresh
      : [
          ...fresh,
          ...pool.filter(strategy =>
            recent.has(normalizedStrategyLabel(strategy.label))
          ),
        ];
  return candidates.slice(0, count);
}

async function artistName(profileId: string): Promise<string> {
  const [profile] = await db
    .select({
      displayName: creatorProfiles.displayName,
      username: creatorProfiles.username,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);
  if (!profile) throw new Error('Creator profile not found');
  return profile.displayName?.trim() || profile.username;
}

function minimalBrief(
  name: string,
  prompt: string,
  source?: MerchSource
): MerchArtistBrief {
  return {
    artist_myth: `${name} merch.`,
    fan_identity:
      'Fans want a wearable graphic that looks designed, not generic.',
    visual_language: ['illustrated graphic', 'band-merch energy'],
    forbidden_cliches: [
      'fake tour dates',
      'generic centered logo',
      'no people, faces, portraits, models, or human figures',
      'no unverified artist likeness',
    ],
    campaign_context: `Artist request: ${prompt}`,
    best_merch_hypothesis: 'A strong illustrated graphic on a premium blank.',
    commercial_angle: 'Wearable artist graphic.',
    risk_level: 'safe',
    ...(source ? { source } : {}),
  };
}

export function buildMerchImagePrompt(
  name: string,
  userPrompt: string,
  strategy: MerchDesignStrategy,
  source: MerchSource,
  recentSelectedLabels: readonly string[] = []
): string {
  const recentLine = recentSelectedLabels.length
    ? `Do not reuse the recently selected strategy families: ${recentSelectedLabels.join(', ')}. This option must remain visibly distinct from them.`
    : '';

  const reference = getMerchFashionReference(strategy.referenceKey);

  return [
    'Goal: a fashion graphic tee a stranger would buy without knowing the artist, good enough for a mall fashion shelf or a premium streetwear rack.',
    `Strategy family: ${strategy.label}.`,
    reference
      ? `Retail look: ${reference.look}. Buyer moment: ${reference.moment}`
      : '',
    reference ? `Illustration brief: ${reference.illustration}.` : '',
    `Concept: ${userPrompt}.`,
    `Use this verified ${source.sourceType.replaceAll('_', ' ')} exactly as the textual source: "${source.sourceText}". Provenance: ${source.provenanceTitle}.`,
    `Composition: ${strategy.composition}.`,
    `Typography, added afterwards by the composer, so leave room and do not draw it: ${strategy.typographyRole}.`,
    `Motif system: ${strategy.motifSystem}.`,
    `Palette: ${strategy.palette}. Density: ${strategy.density}.`,
    'Draw for a black tee: light ink on a transparent ground, centred, nothing touching the edges. Neutral ink first; any accent colour only as a thin line or edge, never a filled block.',
    recentLine,
    'Illustration layer only, no garment and no mockup. Do not render text, names, lettering, logos, marks, dates, or positioning guides. Exact approved typography and marks require a separate deterministic composition stage. Do not depict people, faces, portraits, models, bodies, or human figures. Do not invent, imitate, or imply the artist likeness. Do not recreate logos, trademarks, lyrics, catalog facts, place names, or tour dates from a textual description.',
  ]
    .filter(Boolean)
    .join(' ');
}

function fallbackPricing() {
  return buildMerchPricingSnapshot({
    retailPriceCents: calculateRecommendedSalePriceCents(
      MERCH_DEFAULT_PRINTFUL_PRODUCT_COST_CENTS,
      MERCH_DEFAULT_MARGIN_PRESET,
      { printfulCostSource: 'jovie_default', printfulCostUpdatedAt: null }
    ),
    printfulProductCostCents: MERCH_DEFAULT_PRINTFUL_PRODUCT_COST_CENTS,
    printfulCostSource: 'jovie_default',
    printfulCostUpdatedAt: null,
  });
}

/**
 * Prefer live Printful catalog economics so generated options can publish.
 * Falls back to jovie_default (draft-only) when Printful is unavailable.
 */
async function resolveGenerationPricing(prompt: string) {
  try {
    const catalog = await resolveMerchCatalogSelection(prompt);
    return {
      pricing: catalog.pricing,
      productionWarnings: catalog.providerWarnings,
      productType: catalog.productType,
      productName: catalog.productName,
      catalogProductId: catalog.catalogProductId,
      catalogVariantIds: catalog.catalogVariantIds,
      variantMap: catalog.variantMap,
      colorway: catalog.colorway,
      sizes: catalog.sizes,
      placements: catalog.placements,
      technique: catalog.technique,
    };
  } catch (error) {
    // Draft-only fallback: record it at warning level with a sanitized reason
    // class so a dead Printful catalog is production-visible.
    await captureMerchCatalogFallback({ error });
    return {
      pricing: fallbackPricing(),
      productionWarnings: [] as string[],
      productType: MERCH_DEFAULT_PRINTFUL_PRODUCT.productType,
      productName: MERCH_DEFAULT_PRINTFUL_PRODUCT.productName,
      catalogProductId: MERCH_DEFAULT_PRINTFUL_PRODUCT.catalogProductId,
      catalogVariantIds: Object.values(
        MERCH_DEFAULT_PRINTFUL_PRODUCT.variantMap
      ),
      variantMap: MERCH_DEFAULT_PRINTFUL_PRODUCT.variantMap,
      colorway: MERCH_DEFAULT_PRINTFUL_PRODUCT.colorway,
      sizes: MERCH_DEFAULT_PRINTFUL_PRODUCT.sizes,
      placements: MERCH_DEFAULT_PRINTFUL_PRODUCT.placements,
      technique: MERCH_DEFAULT_PRINTFUL_PRODUCT.technique,
    };
  }
}

/**
 * Selection is the win signal: a model whose design the artist picks earns a
 * higher weight. `weight = 1 + picks` (Laplace-smoothed) so an unpicked model
 * still starts at 1 and stays in rotation via the selector's floor — the A/B
 * gently converges to the artist's preferred aesthetic without ever locking a
 * model out. Pure + exported for testing.
 */
export function selectionCountsToWeights(
  rows: readonly { readonly modelKey: string | null; readonly count: number }[]
): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const { modelKey, count } of rows) {
    if (modelKey) weights[modelKey] = 1 + Math.max(0, count);
  }
  return weights;
}

/** Per-artist model weights from how often each model's design was selected. */
async function getModelSelectionWeights(
  profileId: string
): Promise<Record<string, number>> {
  try {
    const rows = await db
      .select({
        modelKey: drizzleSql<
          string | null
        >`${merchDesignOptions.learning}->>'imageModelKey'`,
        count: drizzleSql<number>`count(*)::int`,
      })
      .from(merchCards)
      .innerJoin(
        merchDesignOptions,
        eq(merchCards.selectedDesignOptionId, merchDesignOptions.id)
      )
      .where(eq(merchCards.creatorProfileId, profileId))
      .groupBy(drizzleSql`${merchDesignOptions.learning}->>'imageModelKey'`);
    return selectionCountsToWeights(rows);
  } catch (error) {
    // Never let a weights read break generation — fall back to equal weighting.
    logger.warn(
      '[merch-designs] model weight read failed; using equal weights',
      {
        err: error instanceof Error ? error.message : String(error),
      }
    );
    return {};
  }
}

/**
 * A selected design is the artist's strongest signal. Keep its strategy out
 * of the next generation batch when alternatives are available, rather than
 * asking the model to make another near-copy of the last approved visual.
 */
async function getRecentSelectedStrategyLabels(
  profileId: string
): Promise<readonly string[]> {
  try {
    const rows = await db
      .select({
        strategy: drizzleSql<
          string | null
        >`${merchDesignOptions.learning}->>'typographyStyle'`,
      })
      .from(merchCards)
      .innerJoin(
        merchDesignOptions,
        eq(merchCards.selectedDesignOptionId, merchDesignOptions.id)
      )
      .where(eq(merchCards.creatorProfileId, profileId))
      .orderBy(desc(merchCards.updatedAt))
      .limit(DEFAULT_DESIGN_COUNT);
    return rows.flatMap(row => (row.strategy ? [row.strategy] : []));
  } catch (error) {
    logger.warn(
      '[merch-designs] recent strategy read failed; generating from full strategy set',
      { err: error instanceof Error ? error.message : String(error) }
    );
    return [];
  }
}

/**
 * Logs the batch-level production receipt: canonical path, contract version,
 * per-option terminal mockup disposition, and final batch disposition.
 */
function toContentReviewView(review: MerchContentReview) {
  return {
    contract_version: review.contractVersion,
    reviewer_version: review.reviewerVersion,
    verdict: review.verdict,
    failure_codes: review.failureCodes,
    confidence: review.confidence,
    reviewed_at: review.reviewedAt,
  };
}

function toContentReviewReceipt(
  optionId: string,
  review: MerchContentReview
): MerchGenerationReceipt['contentReviews'][number] {
  return {
    optionId,
    contractVersion: review.contractVersion,
    reviewerVersion: review.reviewerVersion,
    verdict: review.verdict,
    failureCodes: review.failureCodes,
    confidence: review.confidence,
    reviewedAt: review.reviewedAt,
  };
}

/**
 * Tells the model the truth about the batch. A zero-design batch used to say
 * "Pick one", so Jovie asked the artist to choose from designs that never
 * rendered (chat-merch-never-lands 2026-10-29).
 */
export const MERCH_NO_DESIGNS_NEXT_STEP =
  'No designs rendered. Tell the artist plainly that generation did not produce usable designs and offer to try again. Do not say designs are queued, loading or coming, and do not ask them to pick one.';

export function resolveGenerationNextStep(
  readyCount: number,
  contentReviews: readonly { readonly verdict: string }[]
): string {
  if (readyCount > 0) return 'Pick one and I’ll put it on products.';
  return contentReviews.some(review => review.verdict === 'reject')
    ? MERCH_PERSON_CONTENT_PUBLISH_BLOCKER
    : MERCH_NO_DESIGNS_NEXT_STEP;
}

/** Concept line stored with a generated design. Source suffix stays a separate string. */
export function formatMerchDesignConcept(
  directionLabel: string,
  prompt: string,
  sourceLabel: string | null
): string {
  const sourceSuffix = sourceLabel ? ` · Source: ${sourceLabel}` : '';
  return `${directionLabel} direction: ${prompt}${sourceSuffix}`;
}

/**
 * Generate the Phase-A design carousel. Designs are generated in parallel and
 * returned `ready`; the per-card generating shimmer activates once generation is
 * streamed (follow-up). Failures drop that design rather than failing the batch.
 */
export async function generateMerchDesigns(params: {
  readonly profileId: string;
  readonly clerkUserId: string;
  readonly prompt: string;
  readonly count?: number;
  readonly source: MerchSource;
  readonly conversationId?: string | null;
  readonly turnId?: string | null;
}): Promise<MerchDesignCarouselResult> {
  const startedAt = Date.now();
  const count = resolveMerchConceptCount(params.count, DEFAULT_DESIGN_COUNT);
  if (requiresAssetPreservingRender(params.source)) {
    throw new TypeError(
      'This Library asset needs an asset-preserving render path. Jovie will not recreate an uploaded logo from a text prompt.'
    );
  }

  const generationId = randomUUID();
  const [prerequisites, recentSelectedLabels] = await Promise.all([
    resolveMerchGenerationPrerequisites({
      artistName: () => artistName(params.profileId),
      catalog: () => resolveGenerationPricing(params.prompt),
      modelWeights: () => getModelSelectionWeights(params.profileId),
    }),
    getRecentSelectedStrategyLabels(params.profileId),
  ]);
  const { artistName: name, catalog, modelWeights } = prerequisites;
  const pricing = catalog.pricing;

  logger.info('[merch-designs] generation prerequisites ready', {
    ms: Date.now() - startedAt,
    generationId,
  });

  // The phrase reached here verified, so a phrase the wearability check would
  // skip was the artist's own pick: set it, but only in the quieter looks.
  const assessedTier = assessMerchPhrase(params.source.sourceText, {
    artistName: name,
  }).tier;
  const phraseTier: Exclude<MerchPhraseTier, 'skip'> =
    assessedTier === 'skip' ? 'support' : assessedTier;
  const directions = selectMerchDesignStrategies(
    count,
    recentSelectedLabels,
    phraseTier
  );
  const conceptStartedAt = new Date();
  const conceptPlan = {
    profileId: params.profileId,
    artistName: name,
    prompt: params.prompt,
    source: params.source,
    feedback: await getMerchConceptFeedback(params.profileId),
    product: {
      catalogProductId: catalog.catalogProductId,
      catalogVariantIds: catalog.catalogVariantIds,
      placements: catalog.placements,
      technique: catalog.technique,
      colorway: catalog.colorway,
    },
    candidates: directions.map(strategy => ({
      key: strategy.label,
      strategy,
      prompt: buildMerchImagePrompt(
        name,
        params.prompt,
        strategy,
        params.source,
        recentSelectedLabels
      ),
    })),
  };
  const conceptReceipt = await persistMerchConceptPlan({
    generationId,
    plan: conceptPlan,
    params,
    artistBrief: minimalBrief(name, params.prompt, params.source),
    enteredAt: conceptStartedAt,
  });
  // Bias model selection toward the artist's previous picks while selecting
  // visual strategy families away from their recent choices.
  const reviewedDirections = conceptReceipt.rankedKeys.map(
    key => directions.find(direction => direction.label === key)!
  );
  const grossMargin =
    pricing.retailPriceCents -
    pricing.estimatedPrintfulProductCostCents -
    pricing.stripeFeeEstimateCents -
    pricing.refundReserveCents;

  const promptReview = reviewMerchContent({ prompt: params.prompt });
  const catalogWarnings = catalog.productionWarnings.filter(
    warning =>
      !warning.toLowerCase().includes('printful is not configured') &&
      !warning.toLowerCase().includes('catalog pricing unavailable')
  );

  const persistRejectedOption = async (input: {
    readonly optionId: string;
    readonly optionNumber: number;
    readonly designName: string;
    readonly concept: string;
    readonly review?: MerchContentReview;
  }) =>
    persistUnrenderedMerchOption({
      generationId,
      profileId: params.profileId,
      catalog,
      grossMargin,
      catalogWarnings,
      conceptReview: conceptReceipt,
      ...input,
    });

  if (!canRenderMerchConcept(conceptReceipt.decision)) {
    for (const [index, candidate] of conceptPlan.candidates.entries()) {
      await persistRejectedOption({
        optionId: randomUUID(),
        optionNumber: index + 1,
        designName: `${params.source.sourceText} ${candidate.key}`,
        concept: candidate.prompt,
      });
    }
    return {
      success: true,
      generationId,
      prompt: params.prompt,
      state: 'concept_review_required',
      contractVersion: MERCH_GENERATION_CONTRACT_VERSION,
      nextStep:
        'The ideas need review before I can make artwork. Nothing has been generated.',
      designs: [],
    };
  }

  if (!evaluateMerchCandidateReadiness(promptReview).ready) {
    const optionId = randomUUID();
    await persistRejectedOption({
      optionId,
      optionNumber: 1,
      designName: `${name} quarantined`,
      concept: params.prompt,
      review: promptReview,
    });
    const contentReviews = [toContentReviewReceipt(optionId, promptReview)];
    // Whole-prompt content rejection: a product gate, not a provider incident,
    // so the outcome capture deliberately no-ops for a pure content_reject.
    const failureSummary = buildMerchGenerationFailureSummary({
      requested: count,
      ready: 0,
      failureClasses: ['content_reject'],
    });
    await captureMerchGenerationFailureOutcome({
      generationId,
      failureSummary,
    });
    logMerchGenerationReceipt({
      pipeline: MERCH_CANONICAL_PIPELINE_ID,
      contractVersion: MERCH_GENERATION_CONTRACT_VERSION,
      generationId,
      profileId: params.profileId,
      requestedDesignCount: count,
      readyDesignCount: 0,
      mockups: [],
      contentReviews,
      failureSummary,
      disposition: 'failed',
      durationMs: Date.now() - startedAt,
    });
    await db
      .update(merchGenerationBatches)
      .set({
        status: 'failed',
        completedAt: new Date(),
      })
      .where(eq(merchGenerationBatches.id, generationId));
    return {
      success: true,
      generationId,
      prompt: params.prompt,
      contractVersion: MERCH_GENERATION_CONTRACT_VERSION,
      contentContractVersion: MERCH_CONTENT_CONTRACT_VERSION,
      contentReviews: contentReviews.map(review => ({
        contract_version: review.contractVersion,
        reviewer_version: review.reviewerVersion,
        verdict: review.verdict,
        failure_codes: review.failureCodes,
        confidence: review.confidence,
        reviewed_at: review.reviewedAt,
      })),
      failureSummary,
      nextStep: MERCH_PERSON_CONTENT_PUBLISH_BLOCKER,
      designs: [],
    };
  }

  const attempts = await Promise.all(
    reviewedDirections.map(
      async (
        direction,
        index
      ): Promise<{
        readonly optionId: string;
        readonly preview: MerchDesignPreview | null;
        readonly review: MerchContentReview | null;
        readonly printFileUrl?: string;
        readonly failureClass?: MerchGenerationFailureClass;
      }> => {
        const optionId = randomUUID();
        const sourceLabel = params.source
          ? `${params.source.sourceType.replaceAll('_', ' ')}: ${params.source.provenanceTitle}`
          : null;
        const designName = params.source
          ? `${params.source.sourceText} ${direction.label}`
          : `${name} ${direction.label}`;
        const concept = formatMerchDesignConcept(
          direction.label,
          params.prompt,
          sourceLabel
        );
        // Track the pipeline stage so a per-design failure can be classified
        // (image vs artwork upload vs persist) without leaking raw provider
        // messages anywhere user-facing.
        let stage: MerchGenerationStage = 'graphic';
        try {
          const graphic = await generatePrintGraphic({
            prompt: conceptPlan.candidates.find(
              candidate => candidate.key === direction.label
            )!.prompt,
            selection: { weights: modelWeights },
            content: { prompt: params.prompt, concept },
          });
          stage = 'artwork';
          // The image model draws the illustration only; the verified phrase
          // is set in real type here and the print is checked against the
          // fashion quality bar before it can reach a card.
          const print = await renderFashionPrint({
            layout: direction.layout,
            phrase: params.source.sourceText,
            artistName: name,
            graphic: graphic.image,
            phraseTier,
            accent: direction.layout === 'souvenir_script' ? 'pulse' : null,
          });
          const artwork = await createGeneratedMerchArtwork({
            profileId: params.profileId,
            generationId,
            optionId,
            printFile: print.png,
            productType: catalog.productType,
          });
          stage = 'persist';

          await db.insert(merchDesignOptions).values({
            id: optionId,
            generationBatchId: generationId,
            creatorProfileId: params.profileId,
            optionNumber: index + 1,
            status: 'candidate',
            designLane: 'fashion_graphic_item',
            designName,
            productType: catalog.productType,
            printfulProductName: catalog.productName,
            printfulCatalogProductId: catalog.catalogProductId,
            printfulCatalogVariantIds: catalog.catalogVariantIds,
            variantMap: catalog.variantMap,
            colorway: catalog.colorway,
            availableSizes: catalog.sizes,
            placements: catalog.placements,
            technique: catalog.technique,
            retailPriceCents: pricing.retailPriceCents,
            estimatedPrintfulProductCostCents:
              pricing.estimatedPrintfulProductCostCents,
            estimatedShippingCostCents: pricing.estimatedShippingCostCents,
            estimatedGrossMarginCents: grossMargin,
            artistShareCents: pricing.artistPayoutPerUnitEstimateCents,
            jovieShareCents: pricing.jovieMarginPerUnitEstimateCents,
            pricing,
            concept,
            whyItFits: params.source
              ? `Built from the verified ${params.source.sourceType.replaceAll('_', ' ')} “${params.source.sourceText}”.`
              : 'Illustrated graphic generated for this artist without an invented likeness.',
            mockupUrls: [artwork.mockupUrl],
            printFileUrls: [artwork.printFileUrl],
            productionWarnings: catalogWarnings,
            qualityReview: {
              copyrightRisk: 'unknown',
              typography: 'composed',
              fashionQuality: {
                referenceKey: direction.referenceKey,
                layout: print.plan.layout,
                phraseTier,
                checks: 'passed',
              },
              printFeasible: false,
              artworkHash: createHash('sha256').update(print.png).digest('hex'),
              conceptReview: conceptReceipt,
              contractVersion: MERCH_GENERATION_CONTRACT_VERSION,
              pipeline: MERCH_CANONICAL_PIPELINE_ID,
              mockupStatus: 'pending_mockup',
              ...stampMerchContentReview(graphic.contentReview),
            },
            learning: {
              styleLane: 'fashion_graphic_item',
              typographyStyle: direction.label,
              graphicDensity: direction.density.includes('minimal')
                ? 'minimal'
                : direction.density.includes('high')
                  ? 'maximal'
                  : 'medium',
              garmentColor: catalog.colorway,
              motifs: [direction.motifSystem],
              selectedOverOptionIds: [],
              rejectedAttributes: [],
              imageModelKey: graphic.modelKey,
            },
          });

          return {
            optionId,
            review: graphic.contentReview,
            printFileUrl: artwork.printFileUrl,
            preview: {
              id: optionId,
              option_number: index + 1,
              design_name: designName,
              model_key: graphic.modelKey,
              concept,
              status: 'ready',
              mockup_status: 'pending_mockup',
              preview_url: artwork.mockupUrl,
              slots: {
                artist_name: name,
                short_text: params.source.sourceText,
                source_label: sourceLabel ?? undefined,
                source_type: params.source.sourceType,
              },
              recommended: index === 0,
              product_name: catalog.productName,
              product_type: catalog.productType,
              colorway: catalog.colorway,
              sale_price: formatMerchMoney(pricing.retailPriceCents),
              artist_profit: formatMerchMoney(
                pricing.artistPayoutPerUnitEstimateCents
              ),
              fulfillment: 'Printful standard US',
              profile_destination: 'Artist profile merch section',
              sellability: {
                sellable: false,
                reasons:
                  pricing.printfulCostSource === 'printful'
                    ? conceptReceipt.publicationBlockers
                    : [
                        'Catalog/fulfillment unavailable; approval will quarantine this item as a private draft.',
                      ],
              },
              content_review: toContentReviewView(graphic.contentReview),
            },
          };
        } catch (error) {
          const failureClass = classifyMerchGenerationFailure({
            stage,
            error,
          });
          if (error instanceof MerchPersonContentRejectedError) {
            await persistRejectedOption({
              optionId,
              optionNumber: index + 1,
              designName,
              concept,
              review: error.review,
            });
            logger.warn('[merch-designs] person-content rejected one design', {
              optionId,
              failureCodes: error.review.failureCodes,
            });
            return {
              optionId,
              preview: null,
              review: error.review,
              failureClass,
            };
          }
          logger.warn('[merch-designs] generation failed for one design', {
            optionId,
            failureClass,
            err: error instanceof Error ? error.message : String(error),
          });
          return { optionId, preview: null, review: null, failureClass };
        }
      }
    )
  );

  const ready = attempts.flatMap(attempt =>
    attempt.preview ? [attempt.preview] : []
  );
  const contentReviews = attempts.flatMap(attempt =>
    attempt.review
      ? [toContentReviewReceipt(attempt.optionId, attempt.review)]
      : []
  );
  const failureSummary = buildMerchGenerationFailureSummary({
    requested: count,
    ready: ready.length,
    failureClasses: attempts.flatMap(attempt =>
      attempt.failureClass ? [attempt.failureClass] : []
    ),
  });
  // Production-visible outcome: one incident when nothing rendered for a
  // non-content reason, one warning for a partial batch (no-op otherwise).
  await captureMerchGenerationFailureOutcome({ generationId, failureSummary });

  logger.info('[merch-designs] generation response ready', {
    ms: Date.now() - startedAt,
    generationId,
    requestedDesignCount: count,
    readyDesignCount: ready.length,
    contentReviews,
  });

  const enrichmentDesigns = attempts.flatMap(attempt =>
    attempt.preview && attempt.printFileUrl
      ? [
          {
            optionId: attempt.optionId,
            printFileUrl: attempt.printFileUrl,
            // Enrich with the option's OWN resolved catalog product — the
            // default tee here is what produced tee mockups on hoodie/hat
            // options.
            catalogProductId: catalog.catalogProductId,
            catalogVariantIds: catalog.catalogVariantIds,
            placements: catalog.placements,
            technique: catalog.technique,
            productType: catalog.productType,
          },
        ]
      : []
  );
  if (enrichmentDesigns.length > 0) {
    schedulePrintfulMockupEnrichment({
      generationId,
      profileId: params.profileId,
      startedAt,
      requestedDesignCount: count,
      contentReviews,
      failureSummary,
      designs: enrichmentDesigns,
    });
  } else {
    logMerchGenerationReceipt({
      pipeline: MERCH_CANONICAL_PIPELINE_ID,
      contractVersion: MERCH_GENERATION_CONTRACT_VERSION,
      generationId,
      profileId: params.profileId,
      requestedDesignCount: count,
      readyDesignCount: 0,
      mockups: [],
      contentReviews,
      failureSummary,
      disposition: 'failed',
      durationMs: Date.now() - startedAt,
    });
  }

  await db
    .update(merchGenerationBatches)
    .set({
      status: ready.length > 0 ? 'ready' : 'failed',
      completedAt: new Date(),
    })
    .where(eq(merchGenerationBatches.id, generationId));

  return {
    success: true,
    generationId,
    prompt: params.prompt,
    contractVersion: MERCH_GENERATION_CONTRACT_VERSION,
    contentContractVersion: MERCH_CONTENT_CONTRACT_VERSION,
    contentReviews: contentReviews.map(review => ({
      contract_version: review.contractVersion,
      reviewer_version: review.reviewerVersion,
      verdict: review.verdict,
      failure_codes: review.failureCodes,
      confidence: review.confidence,
      reviewed_at: review.reviewedAt,
    })),
    nextStep: resolveGenerationNextStep(ready.length, contentReviews),
    failureSummary,
    designs: ready,
  };
}

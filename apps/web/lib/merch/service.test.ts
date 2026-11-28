import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CARD_ID,
  CATALOG_PRODUCT_ID,
  CLERK_USER_ID,
  dbHarness,
  GENERATION_ID,
  generation,
  makeCard,
  makeOption,
  makePrintfulSnapshot,
  OPTION_ID,
  OTHER_OPTION_ID,
  PROFILE_ID,
  printfulPricing,
  profile,
  queuePostClaimWrites,
  queuePreclaimReads,
} from './service.test-setup';

const { createMerchArtwork } = await import('./artwork');
const { resolveMerchCatalogSelection } = await import('./catalog');
const { getMerchSourceCandidates } = await import('./source-candidates');
const { createMerchGeneration, selectMerchDesign } = await import('./service');

describe('selectMerchDesign one-card-per-option', () => {
  beforeEach(() => {
    dbHarness.reset();
  });

  it('reuses the canonical card on a sequential same-product retry', async () => {
    const canonical = makeCard();
    queuePreclaimReads(canonical);
    queuePostClaimWrites();

    const result = await selectMerchDesign({
      generationId: GENERATION_ID,
      clerkUserId: CLERK_USER_ID,
      optionId: OPTION_ID,
      catalogProductId: CATALOG_PRODUCT_ID,
    });

    expect(result.success).toBe(true);
    expect(result.merchCardId).toBe(CARD_ID);
    expect(dbHarness.countCalls('insert')).toBe(0);
  });

  it('returns the canonical card when a concurrent select wins the claim', async () => {
    const canonical = makeCard();
    queuePreclaimReads(null);
    dbHarness.queue([{ id: OTHER_OPTION_ID }]); // rejected siblings
    dbHarness.queue([]); // insert().onConflictDoNothing().returning() -> lost
    dbHarness.queue([canonical]); // canonical re-read after losing the race
    queuePostClaimWrites();

    const result = await selectMerchDesign({
      generationId: GENERATION_ID,
      clerkUserId: CLERK_USER_ID,
      optionId: OPTION_ID,
      catalogProductId: CATALOG_PRODUCT_ID,
    });

    expect(result.success).toBe(true);
    expect(result.merchCardId).toBe(CARD_ID);
    // The returned snapshot is the winner's canonical economics/product.
    expect(result.product?.productName).toBe('Bella+Canvas 3001');
    expect(result.product?.retailPrice).toBe('$40.00');
    // Exactly one insert attempted, through the conflict-safe claim path.
    expect(dbHarness.countCalls('insert')).toBe(1);
    expect(dbHarness.countCalls('onConflictDoNothing')).toBe(1);
  });

  it('throws the deterministic product-conflict error for a losing conflicting product', async () => {
    const canonical = makeCard({
      printful: makePrintfulSnapshot({ catalogProductId: 999 }),
    });
    queuePreclaimReads(null);
    dbHarness.queue([{ id: OTHER_OPTION_ID }]);
    dbHarness.queue([]); // lost the claim race
    dbHarness.queue([canonical]); // winner's card carries a different product

    await expect(
      selectMerchDesign({
        generationId: GENERATION_ID,
        clerkUserId: CLERK_USER_ID,
        optionId: OPTION_ID,
        catalogProductId: CATALOG_PRODUCT_ID,
      })
    ).rejects.toThrow('A product is already selected for this merch design');
    expect(dbHarness.countCalls('insert')).toBe(1);
    expect(dbHarness.countCalls('onConflictDoNothing')).toBe(1);
  });

  it('inserts exactly one card when this call wins the claim', async () => {
    const card = makeCard();
    queuePreclaimReads(null);
    dbHarness.queue([{ id: OTHER_OPTION_ID }]);
    dbHarness.queue([card]); // insert().returning() -> won
    queuePostClaimWrites();

    const result = await selectMerchDesign({
      generationId: GENERATION_ID,
      clerkUserId: CLERK_USER_ID,
      optionId: OPTION_ID,
      catalogProductId: CATALOG_PRODUCT_ID,
    });

    expect(result.merchCardId).toBe(CARD_ID);
    expect(dbHarness.countCalls('insert')).toBe(1);
    expect(dbHarness.countCalls('onConflictDoNothing')).toBe(1);
  });
});

describe('selectMerchDesign with a concept-reviewed design', () => {
  beforeEach(() => {
    dbHarness.reset();
  });

  it('makes a private draft card and never publishes it', async () => {
    // Every chat-made design carries a concept review. Picking one used to
    // throw the rights blocker, so no chat-made design could become a draft.
    const conceptOption = makeOption({
      qualityReview: { conceptReview: { status: 'approved' } },
    });
    dbHarness.queue([conceptOption]);
    dbHarness.queue([generation]);
    dbHarness.queue([]); // no existing card
    dbHarness.queue([profile]);
    dbHarness.queue([{ id: OTHER_OPTION_ID }]); // rejected siblings
    dbHarness.queue([makeCard()]); // insert().returning() -> won
    queuePostClaimWrites();

    const result = await selectMerchDesign({
      generationId: GENERATION_ID,
      clerkUserId: CLERK_USER_ID,
      optionId: OPTION_ID,
      catalogProductId: CATALOG_PRODUCT_ID,
      publish: true,
    });

    expect(result.success).toBe(true);
    expect(result.merchCardId).toBe(CARD_ID);
    const inserted = dbHarness.methodArgs('values') as Array<{
      status?: string;
    }>;
    expect(inserted[0]?.status).toBe('draft');
  });
});

describe('createMerchGeneration generalized lane copy', () => {
  beforeEach(() => {
    dbHarness.reset();
    vi.mocked(createMerchArtwork).mockClear();
    vi.mocked(resolveMerchCatalogSelection).mockResolvedValue({
      catalogProductId: CATALOG_PRODUCT_ID,
      productName: 'Bella+Canvas 3001',
      productType: 'tshirt',
      colorway: 'black',
      variantMap: { '4016': 0 },
      catalogVariantIds: [4016],
      sizes: ['M'],
      placements: ['front'],
      technique: 'dtg',
      availabilityRegion: 'US',
      shippingProfile: 'default',
      pricing: printfulPricing,
      providerWarnings: [],
    });
  });

  it('writes creator-agnostic briefs and option copy', async () => {
    dbHarness.queue([profile]); // getCreatorProfileForMerch
    dbHarness.queue([]); // getReleaseContext
    dbHarness.queue(undefined); // insert merchGenerationBatches
    dbHarness.queue([makeOption({ id: 'option-1' })]);
    dbHarness.queue([makeOption({ id: 'option-2' })]);
    dbHarness.queue([makeOption({ id: 'option-3' })]);
    dbHarness.queue(undefined); // update merchGenerationBatches -> ready

    const result = await createMerchGeneration({
      profileId: PROFILE_ID,
      clerkUserId: CLERK_USER_ID,
      prompt: 'make something for fans',
    });

    expect(result.success).toBe(true);
    expect(result.artistBrief.artist_myth).toContain(
      'independent creative work'
    );
    expect(result.artistBrief.best_merch_hypothesis).toContain(
      'creator naming'
    );
    expect(result.artistBrief.commercial_angle).toContain('creator merch');

    const artworkCalls = vi
      .mocked(createMerchArtwork)
      .mock.calls.map(([params]) => params);
    expect(artworkCalls.map(call => call.lane)).toEqual([
      'band_tour_uniform',
      'fashion_graphic_item',
      'artist_world_artifact',
    ]);
    const generatedCopy = artworkCalls
      .map(call => `${call.designName} ${call.concept}`)
      .join(' ');
    expect(generatedCopy).toContain('signature uniform');
    expect(generatedCopy).toContain('creator merch');
    expect(generatedCopy).toContain('creator world');
    expect(generatedCopy).not.toMatch(/tour|merch table|artist merch/i);
  });

  function queueGeneration() {
    dbHarness.queue([profile]); // getCreatorProfileForMerch
    dbHarness.queue([]); // getReleaseContext
    dbHarness.queue(undefined); // insert merchGenerationBatches
    dbHarness.queue([makeOption({ id: 'option-1' })]);
    dbHarness.queue([makeOption({ id: 'option-2' })]);
    dbHarness.queue([makeOption({ id: 'option-3' })]);
    dbHarness.queue(undefined); // update merchGenerationBatches -> ready
  }

  const catalogCandidate = (
    sourceText: string,
    wearability: 'hero' | 'support' | 'skip'
  ) => ({
    sourceType: 'song_title' as const,
    sourceText,
    provenanceTitle: sourceText,
    rightsStatus: 'owned' as const,
    merchScore: wearability === 'skip' ? 0 : 90,
    wearability,
    whyItWorks: '',
  });

  it('prints the strongest wearable catalog phrase, never a weak one', async () => {
    vi.mocked(getMerchSourceCandidates).mockResolvedValueOnce([
      catalogCandidate('Never Say a Word', 'skip'),
      catalogCandidate('Save the Night', 'hero'),
    ]);
    queueGeneration();

    await createMerchGeneration({
      profileId: PROFILE_ID,
      clerkUserId: CLERK_USER_ID,
      prompt: 'make something for fans',
    });

    const phrases = vi
      .mocked(createMerchArtwork)
      .mock.calls.map(([params]) => params.phrase);
    expect(phrases).toEqual([
      'Save the Night',
      'Save the Night',
      'Save the Night',
    ]);
  });

  it('keeps a requested phrase that stands alone and replaces one that does not', async () => {
    queueGeneration();
    await createMerchGeneration({
      profileId: PROFILE_ID,
      clerkUserId: CLERK_USER_ID,
      prompt: 'release drop',
      phrase: 'Take Me Over',
    });
    expect(vi.mocked(createMerchArtwork).mock.calls[0]?.[0].phrase).toBe(
      'Take Me Over'
    );

    vi.mocked(createMerchArtwork).mockClear();
    vi.mocked(getMerchSourceCandidates).mockResolvedValueOnce([]);
    queueGeneration();
    await createMerchGeneration({
      profileId: PROFILE_ID,
      clerkUserId: CLERK_USER_ID,
      prompt: 'release drop',
      phrase: 'Never Say a Word',
    });
    expect(vi.mocked(createMerchArtwork).mock.calls[0]?.[0].phrase).toBeNull();
  });
});

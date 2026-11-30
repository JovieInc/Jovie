import { createHash } from 'node:crypto';
import { z } from 'zod';

const timestamp = z.string().datetime({ offset: true });
const page = z.string().url().max(2048);
const count = z.number().int().nonnegative().safe();
const query = z.string().trim().min(1).max(300);
const evidenceId = z.string().trim().min(1).max(200);

const searchConsoleSnapshot = z
  .object({
    receiptId: evidenceId,
    // These are Google web search observations aggregated by the receipt producer.
    source: z.enum(['bulk_export', 'search_analytics']),
    property: z.literal('sc-domain:jov.ie'),
    collectedAt: timestamp,
    startDate: z.string().date(),
    endDate: z.string().date(),
    coverage: z.enum(['complete_for_slice', 'partial', 'unknown']),
    rows: z
      .array(
        z
          .object({
            page,
            query: query.nullable(),
            country: z.string().regex(/^[a-z]{3}$/),
            device: z.enum(['DESKTOP', 'MOBILE', 'TABLET']),
            impressions: count,
            clicks: count,
            averagePosition: z.number().min(1).nullable(),
          })
          .refine(row => row.clicks <= row.impressions)
      )
      .max(500),
  })
  .refine(
    snapshot =>
      snapshot.startDate <= snapshot.endDate &&
      new Set(
        snapshot.rows.map(row =>
          JSON.stringify([row.page, row.query, row.country, row.device])
        )
      ).size === snapshot.rows.length
  );

export const searchVisibilityInputSchema = z.object({
  creatorProfileId: z.string().uuid(),
  baseline: searchConsoleSnapshot.optional(),
  reobservation: searchConsoleSnapshot.optional(),
  serp: z
    .object({
      provider: evidenceId,
      searchId: evidenceId,
      fetchedAt: timestamp,
      query,
      country: z.string().regex(/^[A-Z]{2}$/),
      location: z.string().trim().min(1).max(200).optional(),
      locationUsed: z.string().trim().min(1).max(200).optional(),
      language: z.string().regex(/^[a-z]{2}$/),
      device: z.enum(['desktop', 'mobile', 'tablet']),
      organicResults: z
        .array(
          z.object({
            position: z.number().int().min(1).max(10),
            url: page,
          })
        )
        .max(10)
        .refine(
          results =>
            new Set(results.map(result => result.position)).size ===
            results.length
        ),
    })
    .optional(),
  intervention: z
    .object({
      opportunityKey: evidenceId,
      publicationReceiptId: evidenceId,
      publishedAt: timestamp,
    })
    .optional(),
  outcomes: z
    .object({
      attributionReceiptId: evidenceId,
      qualifiedVisits: count.nullable(),
      artistOrFanActions: count.nullable(),
      revenueMinorUnits: count.nullable(),
      currency: z.string().regex(/^[A-Z]{3}$/),
    })
    .optional(),
});

export type SearchVisibilityInput = z.infer<typeof searchVisibilityInputSchema>;
type Snapshot = z.infer<typeof searchConsoleSnapshot>;
type OwnedPage = { id: string; url: string; kind: 'profile' | 'release' };

function opportunityKey(
  profileId: string,
  entityId: string,
  queryText: string,
  country: string,
  device: string
) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        'review_search_snippet',
        profileId,
        entityId,
        queryText,
        country,
        device,
      ])
    )
    .digest('hex');
}

const googleDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function projectSearchVisibility(
  input: SearchVisibilityInput,
  artistName: string,
  pages: readonly OwnedPage[],
  now: Date
) {
  const owned = new Map(pages.map(item => [item.url, item]));
  function projectSnapshot(snapshot?: Snapshot) {
    if (!snapshot) return null;
    const { rows, ...receipt } = snapshot;
    const ageDays =
      (Date.parse(googleDate.format(now)) - Date.parse(receipt.endDate)) /
      86_400_000;
    return {
      ...receipt,
      freshness:
        ageDays < 0 ||
        Date.parse(receipt.collectedAt) > now.getTime() ||
        googleDate.format(new Date(receipt.collectedAt)) <= receipt.endDate
          ? 'invalid'
          : ageDays > 7
            ? 'stale'
            : 'recent',
      excludedRows: rows.filter(row => !owned.has(row.page)).length,
      observations: rows.flatMap(row => {
        const entity = owned.get(row.page);
        if (!entity) return [];
        return [
          {
            ...row,
            entity,
            ctr: row.impressions > 0 ? row.clicks / row.impressions : null,
            demand:
              row.query === null
                ? 'anonymized'
                : row.query.toLowerCase().includes(artistName.toLowerCase())
                  ? 'artist_name_match'
                  : 'unclassified',
          },
        ];
      }),
    } as const;
  }

  const baseline = projectSnapshot(input.baseline);
  const reobservation = projectSnapshot(input.reobservation);
  const opportunities =
    baseline?.freshness === 'recent'
      ? baseline.observations.flatMap(row => {
          if (
            !row.query ||
            row.impressions < 100 ||
            row.ctr === null ||
            row.ctr >= 0.02 ||
            row.averagePosition === null ||
            row.averagePosition > 10
          ) {
            return [];
          }
          const key = opportunityKey(
            input.creatorProfileId,
            row.entity.id,
            row.query,
            row.country,
            row.device
          );
          if (key === input.intervention?.opportunityKey) return [];
          return [
            {
              key,
              query: row.query,
              country: row.country,
              device: row.device,
              page: row.page,
              job: 'Help searchers identify the relevant artist or release.',
              recommendation:
                'Review the page title and description for a small reversible draft through the existing approval and publication workflow.',
            },
          ];
        })
      : [];

  const intervention = input.intervention;
  const matchOpportunity =
    intervention &&
    baseline?.observations.find(
      row =>
        row.query !== null &&
        opportunityKey(
          input.creatorProfileId,
          row.entity.id,
          row.query,
          row.country,
          row.device
        ) === intervention.opportunityKey
    );
  const actionDay =
    intervention && googleDate.format(new Date(intervention.publishedAt));
  const followup =
    matchOpportunity &&
    reobservation?.observations.find(
      row =>
        row.page === matchOpportunity.page &&
        row.query === matchOpportunity.query &&
        row.country === matchOpportunity.country &&
        row.device === matchOpportunity.device
    );
  const comparable = Boolean(
    intervention &&
      actionDay &&
      baseline &&
      reobservation &&
      followup &&
      baseline.receiptId !== reobservation.receiptId &&
      baseline.source === reobservation.source &&
      baseline.coverage === 'complete_for_slice' &&
      reobservation.coverage === 'complete_for_slice' &&
      baseline.freshness !== 'invalid' &&
      reobservation.freshness === 'recent' &&
      baseline.endDate < actionDay &&
      reobservation.startDate > actionDay &&
      Date.parse(baseline.collectedAt) <=
        Date.parse(intervention.publishedAt) &&
      Date.parse(baseline.endDate) - Date.parse(baseline.startDate) ===
        Date.parse(reobservation.endDate) - Date.parse(reobservation.startDate)
  );

  const serp = input.serp;
  return {
    creatorProfileId: input.creatorProfileId,
    pages,
    ownedSearchPerformance: {
      disclosure:
        'Search Console reports impressions and clicks for owned Google results, segmented by query, page, country and device. Anonymized queries and incomplete coverage can hide demand. It provides no city or state rank or competing result set.',
      dateTimezone: 'America/Los_Angeles',
      provenance: 'operator_supplied_source_receipts',
      baseline,
      reobservation,
    },
    observedSerpPresence: {
      disclosure:
        'One localized organic result sample. Placement depends on the provider, location, language, device and time. An absent result is absent from this sample only. Entity panels are outside organic coverage.',
      sample: serp
        ? {
            ...serp,
            organicResults: serp.organicResults.map(result => ({
              ...result,
              entity: owned.get(result.url) ?? null,
            })),
          }
        : null,
    },
    opportunities,
    intervention: intervention
      ? {
          ...intervention,
          status: comparable
            ? 'google_reobserved'
            : 'awaiting_comparable_evidence',
          comparison: comparable
            ? { baseline: matchOpportunity, after: followup }
            : null,
        }
      : null,
    businessOutcomes: comparable ? (input.outcomes ?? null) : null,
  } as const;
}

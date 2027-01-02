import { COPY_FALLBACKS } from '@/data/copyFallbacks';
import {
  rankSocialInboxDrafts,
  type SocialInboxRankingPreferences,
} from '@/lib/connectors/social-inbox-ranker';
import {
  parseSocialReplyDraft,
  type SocialReplyAuthorKind,
} from '@/lib/connectors/social-reply-draft';
import {
  SOCIAL_REPLY_DRAFT_KIND,
  WORKFLOW_CAPTURE_REQUEST_KIND,
  YOUTUBE_THUMBNAIL_CANDIDATE_KIND,
} from '@/lib/connectors/suggested-action-kinds';
import {
  WorkflowCaptureExecutionResultSchema,
  WorkflowCaptureRequestPayloadSchema,
} from '@/lib/workflow-capture/contract';
import {
  formatBrandDealOpportunityMetadata,
  parseBrandDealOpportunity,
} from './brand-deal-opportunity';
import {
  formatFundingOpportunityMetadata,
  parseFundingOpportunity,
} from './funding-opportunity';
import {
  isReportKind,
  parseReportMeasurement,
} from './opportunity-inbox-report';
import {
  classifyOpportunitySignalType,
  OPPORTUNITY_SIGNAL_TYPE_META,
} from './opportunity-inbox-signal-type';
import { classifySuggestedActionCategory } from './opportunity-inbox-tour-dates';
import type {
  OpportunityInboxCardCategory,
  OpportunityInboxCardViewModel,
  OpportunityInboxData,
  OpportunityInboxTourDates,
} from './opportunity-inbox-types';
import { parseYouTubeThumbnailCandidate } from './youtube-thumbnail-candidate';

interface SuggestedActionRow {
  readonly id: string;
  readonly kind: string;
  readonly payload: unknown;
  readonly rationale: string | null;
  readonly executionResult?: unknown;
  readonly createdAt: Date;
  /** Persisted classification (nullable pre-backfill / pre-migration). */
  readonly signalType?: string | null;
}

const PRIMARY_ACTION_LABEL_BY_KIND: Readonly<Record<string, string>> = {
  'calendar.create_event': 'Add to calendar',
  'brand_deal.opportunity': 'Approve buyer',
  'funding.opportunity': 'Review application',
  [WORKFLOW_CAPTURE_REQUEST_KIND]: 'Record',
  [SOCIAL_REPLY_DRAFT_KIND]: 'Approve Reply',
};

const SOCIAL_REPLY_TYPE_LABEL_BY_AUTHOR_KIND: Readonly<
  Record<SocialReplyAuthorKind, string>
> = {
  fan: 'Fan Reply',
  collab: 'Collab Request',
  booking: 'Booking Inquiry',
  sponsorship: 'Sponsorship Offer',
  press: 'Press',
  playlist: 'Playlist',
  anonymous: 'Fan Reply',
};

function primaryActionLabelFor(
  kind: string,
  category: OpportunityInboxCardCategory
): string {
  if (category === 'tour_date') {
    return 'Confirm date';
  }
  return PRIMARY_ACTION_LABEL_BY_KIND[kind] ?? 'Approve';
}

function titleFromPayload(payload: unknown, category?: string): string {
  const fallback =
    category === 'report' ? 'Experiment result' : COPY_FALLBACKS.suggestion;
  if (!payload || typeof payload !== 'object') {
    return fallback;
  }

  const title = (payload as { title?: unknown }).title;
  return typeof title === 'string' && title.trim().length > 0
    ? title.trim()
    : fallback;
}

function whyFromRow(row: SuggestedActionRow, category?: string): string {
  const rationale = row.rationale?.trim();
  if (rationale) {
    return rationale;
  }

  if (row.payload && typeof row.payload === 'object') {
    const payloadRationale = (row.payload as { rationale?: unknown }).rationale;
    if (typeof payloadRationale === 'string' && payloadRationale.trim()) {
      return payloadRationale.trim();
    }
  }

  if (category === 'report') {
    return 'Jovie measured the results of your experiment.';
  }
  return 'Jovie found a booking signal worth your review.';
}

function visualFromPayload(
  payload: unknown,
  fallbackAlt: string
): OpportunityInboxCardViewModel['visual'] {
  if (!payload || typeof payload !== 'object') return undefined;
  const record = payload as Record<string, unknown>;
  const candidate = [
    record.thumbnailUrl,
    record.imageUrl,
    record.artworkUrl,
    record.coverArtUrl,
  ].find(value => typeof value === 'string' && value.trim());
  if (typeof candidate !== 'string') return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    const alt =
      typeof record.thumbnailAlt === 'string' && record.thumbnailAlt.trim()
        ? record.thumbnailAlt.trim()
        : fallbackAlt;
    return { url: parsed.toString(), alt, fit: 'contain' };
  } catch {
    return undefined;
  }
}

export function mapSuggestedActionToInboxCard(
  row: SuggestedActionRow
): OpportunityInboxCardViewModel {
  // Malformed measurement payloads degrade to the plain suggestion card
  // (report data null) rather than crashing the feed.
  const report = isReportKind(row.kind)
    ? parseReportMeasurement(row.payload)
    : null;
  const brandDeal = parseBrandDealOpportunity(row.kind, row.payload);
  const funding = parseFundingOpportunity(row.kind, row.payload);
  const workflowCapturePayload =
    row.kind === WORKFLOW_CAPTURE_REQUEST_KIND
      ? WorkflowCaptureRequestPayloadSchema.safeParse(row.payload)
      : null;
  const workflowCaptureResult = WorkflowCaptureExecutionResultSchema.safeParse(
    row.executionResult
  );
  const youtubeThumbnail = parseYouTubeThumbnailCandidate(
    row.kind,
    row.payload
  );
  const socialReply = parseSocialReplyDraft(row.kind, row.payload);
  const signalType = classifyOpportunitySignalType(row);
  let category: OpportunityInboxCardCategory;
  if (report) category = 'report';
  else if (brandDeal) category = 'brand_deal';
  else if (funding) category = 'funding';
  else if (youtubeThumbnail) category = 'youtube_thumbnail';
  else if (socialReply) category = 'social_reply';
  else if (workflowCapturePayload?.success) category = 'workflow_capture';
  else category = classifySuggestedActionCategory(row);
  const title = titleFromPayload(row.payload, category);
  const visual = visualFromPayload(row.payload, title);
  let typeLabel: string;
  if (category === 'report') typeLabel = 'Report';
  else if (category === 'workflow_capture') typeLabel = 'Workflow';
  else if (category === 'youtube_thumbnail') typeLabel = 'YouTube Thumbnail';
  else if (category === 'brand_deal') typeLabel = 'Brand Deal';
  else if (category === 'funding') typeLabel = 'Funding';
  else if (socialReply) {
    typeLabel = SOCIAL_REPLY_TYPE_LABEL_BY_AUTHOR_KIND[socialReply.authorKind];
  } else typeLabel = OPPORTUNITY_SIGNAL_TYPE_META[signalType].label;
  let why: string;
  if (brandDeal) why = formatBrandDealOpportunityMetadata(brandDeal);
  else if (funding) why = formatFundingOpportunityMetadata(funding);
  else if (socialReply) {
    why = `Inbound ${socialReply.platform} message from ${socialReply.authorLabel} awaiting your reply.`;
  } else if (youtubeThumbnail) {
    why = `YouTube API snapshot captured ${youtubeThumbnail.apiMetrics.capturedAt}. Approval records intent; publication stays blocked pending a native Studio experiment and provider readback.`;
  } else why = whyFromRow(row, category);
  return {
    id: row.id,
    sourceKind: row.kind,
    signalType,
    // Report cards keep a fixed type label; all other cards use the typed
    // signal-category label (song / event / profile match / suggestion).
    typeLabel,
    createdAt: row.createdAt.toISOString(),
    title,
    why,
    primaryActionLabel:
      (youtubeThumbnail ? 'Approve Candidate' : report?.nextStep?.label) ??
      (workflowCaptureResult.success &&
      workflowCaptureResult.data.state === 'uploaded_needs_review'
        ? 'Send Recording'
        : primaryActionLabelFor(row.kind, category)),
    status: 'pending',
    category,
    ...(visual ? { visual } : {}),
    ...(brandDeal ? { brandDealRankingScore: brandDeal.rankingScore } : {}),
    ...(funding ? { fundingMatchScore: funding.matchScore } : {}),
    ...(report ? { report } : {}),
    ...(workflowCapturePayload?.success
      ? {
          workflowCapture: {
            instructions: workflowCapturePayload.data.instructions,
            startUrl: workflowCapturePayload.data.startUrl ?? null,
            expiresAt: workflowCapturePayload.data.expiresAt,
            state:
              workflowCaptureResult.success &&
              workflowCaptureResult.data.state === 'uploaded_needs_review'
                ? ('uploaded_needs_review' as const)
                : ('pending' as const),
          },
        }
      : {}),
    ...(socialReply
      ? {
          socialReply: {
            platform: socialReply.platform,
            authorLabel: socialReply.authorLabel,
            typeLabel:
              SOCIAL_REPLY_TYPE_LABEL_BY_AUTHOR_KIND[socialReply.authorKind],
            inboundText: socialReply.inboundText,
            draftedText: socialReply.draftedText,
            sourceUrl: socialReply.sourceUrl,
            videoTitle: socialReply.provenance?.videoTitle ?? null,
            likeCount: socialReply.provenance?.likeCount ?? null,
            executionState: socialReply.executionState,
            revisionCount: socialReply.revisions.length,
          },
        }
      : {}),
    ...(youtubeThumbnail
      ? {
          youtubeThumbnail: {
            channelId: youtubeThumbnail.channelId,
            youtubeVideoId: youtubeThumbnail.youtubeVideoId,
            currentThumbnailUrl: youtubeThumbnail.currentThumbnailUrl,
            candidateImageUrl: youtubeThumbnail.candidateImageUrl,
            artifactSha256: youtubeThumbnail.artifactSha256,
            apiMetrics: {
              capturedAt: youtubeThumbnail.apiMetrics.capturedAt,
              views: youtubeThumbnail.apiMetrics.views,
              watchTimeMinutes: youtubeThumbnail.apiMetrics.watchTimeMinutes,
              avgViewDurationSeconds:
                youtubeThumbnail.apiMetrics.avgViewDurationSeconds,
            },
            publicationBlockedReason: youtubeThumbnail.publicationGate.reason,
          },
        }
      : {}),
  };
}

/**
 * A pending row is renderable creator work only when its payload survives
 * the same validation the card mapper applies. Rows that fail parse are
 * dropped from the feed rather than rendered as broken cards — invalid
 * payloads never inflate the creator-work set.
 */
export function isCreatorReviewRenderableRow(row: SuggestedActionRow): boolean {
  const signalType = classifyOpportunitySignalType(row);
  if (
    signalType === 'brand_deal' &&
    !parseBrandDealOpportunity(row.kind, row.payload)
  ) {
    return false;
  }
  if (
    row.kind === WORKFLOW_CAPTURE_REQUEST_KIND &&
    !WorkflowCaptureRequestPayloadSchema.safeParse(row.payload).success
  ) {
    return false;
  }
  if (
    row.kind === YOUTUBE_THUMBNAIL_CANDIDATE_KIND &&
    !parseYouTubeThumbnailCandidate(row.kind, row.payload)
  ) {
    return false;
  }
  if (
    row.kind === SOCIAL_REPLY_DRAFT_KIND &&
    !parseSocialReplyDraft(row.kind, row.payload)
  ) {
    return false;
  }
  return true;
}

export function buildOpportunityInboxData(
  rows: readonly SuggestedActionRow[],
  tourDates?: OpportunityInboxTourDates,
  ranking?: {
    readonly now?: Date;
    readonly preferences?: SocialInboxRankingPreferences;
  }
): OpportunityInboxData {
  const entries = rows.flatMap(row =>
    isCreatorReviewRenderableRow(row)
      ? [{ card: mapSuggestedActionToInboxCard(row), row }]
      : []
  );
  // Preserve the existing report and brand-deal lanes, then rank inbound social
  // replies by ROI. The score stays server-internal and is never rendered.
  const reportCards = entries
    .map(entry => entry.card)
    .filter(card => card.category === 'report');
  const brandDealCards = entries
    .map(entry => entry.card)
    .filter(card => card.category === 'brand_deal')
    .sort(
      (a, b) => (b.brandDealRankingScore ?? 0) - (a.brandDealRankingScore ?? 0)
    );
  const socialReplyCards = rankSocialInboxDrafts(
    entries.flatMap(entry => {
      const socialReply = parseSocialReplyDraft(
        entry.row.kind,
        entry.row.payload
      );
      return socialReply
        ? [
            {
              ...socialReply,
              id: entry.card.id,
              card: entry.card,
            },
          ]
        : [];
    }),
    ranking
  ).map(entry => entry.card);
  const otherCards = entries
    .map(entry => entry.card)
    .filter(
      card =>
        card.category !== 'report' &&
        card.category !== 'brand_deal' &&
        card.category !== 'social_reply'
    );
  return {
    cards: [
      ...reportCards,
      ...brandDealCards,
      ...socialReplyCards,
      ...otherCards,
    ].slice(0, 50),
    availability: {
      suggestedActions: 'available',
      tourDates: tourDates
        ? (tourDates.availability ?? 'unknown')
        : 'not_requested',
    },
    // JOV-8967: the empty Inbox stays quiet — no setup CTAs here. Setup steps
    // live on Home and render there only while setup is incomplete.
    emptyActionCards: [],
    ...(tourDates ? { tourDates } : {}),
  };
}

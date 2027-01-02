import { z } from 'zod';
import { parseBrandDealOpportunity } from './brand-deal-opportunity';
import { parseFundingOpportunity } from './funding-opportunity';
import { isReportKind } from './opportunity-inbox-report';
import { isProfileActionKind, parseProfileAction } from './profile-action';
import { parseSocialReplyDraft } from './social-reply-draft';
import {
  BRAND_DEAL_OPPORTUNITY_KIND,
  CALENDAR_CREATE_EVENT_KIND,
  FUNDING_OPPORTUNITY_KIND,
  SOCIAL_REPLY_DRAFT_KIND,
  WORKFLOW_CAPTURE_REQUEST_KIND,
  YOUTUBE_THUMBNAIL_CANDIDATE_KIND,
  YOUTUBE_THUMBNAIL_PLAYBOOK_KIND,
} from './suggested-action-kinds';
import { parseYouTubeThumbnailCandidate } from './youtube-thumbnail-candidate';

const CalendarPayloadSchema = z.object({
  title: z.string().trim().min(1),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }).nullish(),
  timeZone: z.string().trim().min(1).optional(),
  description: z.string().trim().min(1).optional(),
  location: z.string().trim().min(1).optional(),
  venueName: z.string().trim().min(1).nullish(),
  city: z.string().trim().min(1).nullish(),
  region: z.string().trim().min(1).nullish(),
  country: z.string().trim().min(1).nullish(),
});

export interface ApprovedCalendarPayload {
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt?: string;
  readonly timeZone: string;
  readonly description?: string;
  readonly location?: string;
}

export type SuggestedActionDispatch =
  | {
      readonly mode: 'calendar-workflow';
      readonly eventPayload: ApprovedCalendarPayload;
    }
  | {
      readonly mode: 'decision-only';
      readonly family:
        | 'brand-deal'
        | 'funding'
        | 'youtube-thumbnail'
        | 'social-reply';
    }
  | { readonly mode: 'workflow-capture' }
  | { readonly mode: 'next-step-only' }
  | { readonly mode: 'profile-consent' }
  | { readonly mode: 'invalid'; readonly error: string };

function parseCalendarPayload(
  payload: unknown
): ApprovedCalendarPayload | null {
  const parsed = CalendarPayloadSchema.safeParse(payload);
  if (!parsed.success) return null;

  const locationParts = [
    parsed.data.venueName,
    parsed.data.city,
    parsed.data.region,
    parsed.data.country,
  ].filter((part): part is string => Boolean(part));
  const location = parsed.data.location ?? locationParts.join(', ');

  return {
    title: parsed.data.title,
    startsAt: parsed.data.startsAt,
    ...(parsed.data.endsAt ? { endsAt: parsed.data.endsAt } : {}),
    timeZone: parsed.data.timeZone ?? 'UTC',
    ...(parsed.data.description
      ? { description: parsed.data.description }
      : {}),
    ...(location ? { location } : {}),
  };
}

/**
 * Closed registry for every suggested-action approval behavior.
 * Unknown or malformed kinds never inherit another action's side effect.
 */
export function resolveSuggestedActionDispatch(input: {
  readonly kind: string;
  readonly payload: unknown;
  readonly signalType?: string | null;
}): SuggestedActionDispatch {
  if (typeof input.kind !== 'string' || input.kind.trim().length === 0) {
    return { mode: 'invalid', error: 'unsupported-action-kind' };
  }

  if (isProfileActionKind(input.kind)) {
    return parseProfileAction(input.kind, input.payload)
      ? { mode: 'profile-consent' }
      : { mode: 'invalid', error: 'invalid-profile-action' };
  }

  if (
    input.kind === BRAND_DEAL_OPPORTUNITY_KIND ||
    input.signalType === 'brand_deal'
  ) {
    return parseBrandDealOpportunity(input.kind, input.payload)
      ? { mode: 'decision-only', family: 'brand-deal' }
      : { mode: 'invalid', error: 'brand-deal-evidence-unverified' };
  }

  if (
    input.kind === FUNDING_OPPORTUNITY_KIND ||
    input.signalType === 'funding'
  ) {
    return parseFundingOpportunity(input.kind, input.payload)
      ? { mode: 'decision-only', family: 'funding' }
      : { mode: 'invalid', error: 'funding-opportunity-unverified' };
  }

  if (input.kind === CALENDAR_CREATE_EVENT_KIND) {
    const eventPayload = parseCalendarPayload(input.payload);
    return eventPayload
      ? { mode: 'calendar-workflow', eventPayload }
      : { mode: 'invalid', error: 'invalid-calendar-payload' };
  }

  if (input.kind === YOUTUBE_THUMBNAIL_CANDIDATE_KIND) {
    return parseYouTubeThumbnailCandidate(input.kind, input.payload)
      ? { mode: 'decision-only', family: 'youtube-thumbnail' }
      : { mode: 'invalid', error: 'invalid-youtube-thumbnail-candidate' };
  }

  if (input.kind === YOUTUBE_THUMBNAIL_PLAYBOOK_KIND) {
    return { mode: 'decision-only', family: 'youtube-thumbnail' };
  }

  if (input.kind === SOCIAL_REPLY_DRAFT_KIND) {
    // Approve records the durable human decision; the reply executor binds to
    // the approved row and drives checking → sending → verified itself.
    return parseSocialReplyDraft(input.kind, input.payload)
      ? { mode: 'decision-only', family: 'social-reply' }
      : { mode: 'invalid', error: 'invalid-social-reply-draft' };
  }

  if (input.kind === WORKFLOW_CAPTURE_REQUEST_KIND) {
    return { mode: 'workflow-capture' };
  }

  if (isReportKind(input.kind)) {
    return { mode: 'next-step-only' };
  }

  return { mode: 'invalid', error: 'unsupported-action-kind' };
}

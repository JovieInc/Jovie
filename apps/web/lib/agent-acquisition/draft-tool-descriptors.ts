import { z } from 'zod';
import { agentArtistInputSchema } from './artist-input';
import {
  agentAcquisitionSchema,
  createAgentDraftSchema,
  prepareReleaseLaunchSchema,
} from './draft-contract';
import {
  answerQuestionSchema,
  claimHandleSchema,
  draftRefSchema,
  publishProfileSchema,
  shareProfileSchema,
} from './golden-path';

export const agentDraftSearchInputSchema = agentArtistInputSchema.extend({
  acquisition: agentAcquisitionSchema,
});

/** Golden-path step tools; capability-scoped like every other write tool. */
const GOLDEN_PATH_DRAFT_TOOLS = [
  {
    name: 'claim_handle' as const,
    title: 'Claim a handle',
    description:
      'Check and reserve the draft artist\u2019s jov.ie handle (the profile URL). Returns availability with numbered suggested alternatives when taken. High-reach artists are routed to the existing verification path. The reservation completes when the artist signs in through claim_url; nothing is public until they publish.',
    inputSchema: z.toJSONSchema(claimHandleSchema),
    annotations: {
      title: 'Claim a handle',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'answer_onboarding_question' as const,
    title: 'Record a Mom Test answer',
    description:
      "Record one onboarding Mom Test answer on the draft: lastGrowthAttempt (the artist's most recent growth attempt and how it went) or promoSpend (what they pay each month to promote their music, one of none, under_50, 50_plus). The exact question wording ships in the Jovie skill. Ask in your own voice; never lead or ask willingness-to-pay.",
    inputSchema: z.toJSONSchema(answerQuestionSchema),
    annotations: {
      title: 'Record a Mom Test answer',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'get_qualification' as const,
    title: 'Get qualification',
    description:
      'Run the shared onboarding qualification for the draft artist. Returns qualified or queued with a reason; queued carries the locked line "Your handle is reserved. You\'re on the waitlist."',
    inputSchema: z.toJSONSchema(draftRefSchema),
    annotations: {
      title: 'Get qualification',
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'build_profile' as const,
    title: 'Build profile preview',
    description:
      "Build the draft profile from the artist's public data, including the real catalog preview when available. Read-only preview for the artist; nothing is published.",
    inputSchema: z.toJSONSchema(draftRefSchema),
    annotations: {
      title: 'Build profile preview',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'publish_profile' as const,
    title: 'Publish profile',
    description:
      'Publish step. Agents never publish: show claim_url so the artist signs in on Jovie and publishes from their dashboard. Returns claim_required until the draft is claimed.',
    inputSchema: z.toJSONSchema(publishProfileSchema),
    annotations: {
      title: 'Publish profile',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'share_profile' as const,
    title: 'Share a profile',
    description:
      'Return the public jov.ie profile URL plus a factual share line for an already-public profile. Never shares a private or unpublished profile.',
    inputSchema: z.toJSONSchema(shareProfileSchema),
    annotations: {
      title: 'Share a profile',
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'start_upgrade' as const,
    title: 'Start upgrade',
    description:
      'Return the existing Jovie checkout entry for the draft artist (claim/start). Plans and prices are shown on Jovie from offer truth; never state a price yourself.',
    inputSchema: z.toJSONSchema(draftRefSchema),
    annotations: {
      title: 'Start upgrade',
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
];

export const AGENT_DRAFT_TOOLS = [
  {
    name: 'artist.search_or_import',
    title: 'Find artist',
    description:
      'Resolve a public Spotify/Apple artist identity or return ranked name candidates. Select an exact ID before drafting. Returns a private, seven-day draft_token; retain it for workspace.create_draft. Creates no account and does not publish.',
    inputSchema: z.toJSONSchema(agentDraftSearchInputSchema),
    annotations: {
      title: 'Find artist',
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'workspace.create_draft',
    title: 'Create artist draft',
    description:
      'Create or resume an unpublished visibility draft using the exact artist_id and draft_token from artist.search_or_import. Retrying the same token resumes the same draft; a token for another artist is rejected. Returns claim_url: show it to the user so they can sign in on Jovie and claim the draft; the artist is matched to its Spotify identity and stays private until the user publishes. Never share draft_token. Never claims ownership, publishes or purchases.',
    inputSchema: z.toJSONSchema(createAgentDraftSchema),
    annotations: {
      title: 'Create artist draft',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'release.prepare_launch',
    title: 'Prepare release launch',
    description:
      'Resolve public release facts and create or resume an unpublished artist, release-page, and smart-link draft. Requires the draft capability. Returns only unresolved questions plus claim_url; when next_action is send_user_claim_url, show claim_url to the user so they can claim it on Jovie, where it stays private until they publish. Never claims, publishes, or purchases.',
    inputSchema: z.toJSONSchema(prepareReleaseLaunchSchema),
    annotations: {
      title: 'Prepare release launch',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  ...GOLDEN_PATH_DRAFT_TOOLS,
];

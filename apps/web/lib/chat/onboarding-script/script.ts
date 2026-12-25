/**
 * Deterministic onboarding response bank (JOV-3806).
 *
 * These are the scripted lines Jovie speaks when the LLM is unavailable
 * (provider error, kill switch). The engine (`engine.ts`) picks the step;
 * this file owns the words. Every line must pass `lintVoice` — enforced by
 * `voice-lint.test.ts` — and follow the persona canon: short, warm to
 * musicians, ruthless to bad systems, real numbers, no hedging, no emoji.
 *
 * Template slots: `{name}`, `{followers}`, `{handle}` — filled by the engine.
 *
 * Editing rule: changing a line's text requires a NEW variant key. PR2 keys
 * conversion stats to `key`; silently re-texting a key corrupts attribution.
 *
 * Copy contract (audit):
 * - 1–2 sentences + action per turn
 * - Before ownership verified: "this artist", never "you"
 * - Followers: "Spotify followers" — no Jovie audience claims, no pipeline words
 */

import {
  ONBOARDING_OPENER_PRIMARY,
  ONBOARDING_WAITLIST_RECEIPT,
} from '@/lib/chat/prompts/onboarding';
import type { SegmentScope } from '@/lib/creator/segment-registry';
import { MUSIC_SEGMENTS } from '@/lib/creator/segments';

export type ScriptStepId =
  | 'greet'
  | 'get_artist'
  | 'confirm_artist'
  | 'confirm_artist_no_data'
  | 'handle'
  | 'attach_social'
  | 'ask_audience'
  | 'instant_access'
  | 'golden_path_admitted'
  | 'signup_undecided'
  | 'waitlist'
  | 'waitlist_signed_in'
  | 'done'
  | 'stream_error'
  | 'ownership_conflict'
  | 'clarify'
  | 'faq_what'
  | 'faq_price'
  | 'faq_time'
  | 'faq_ownership'
  | 'faq_spotify';

export interface ScriptLine {
  readonly key: `${ScriptStepId}:${string}`;
  readonly stepId: ScriptStepId;
  readonly variant: string;
  readonly text: string;
  /**
   * Segment scope (JOV-9679). Omitted means untagged legacy copy: shown until
   * a non-matching segment is resolved, then dropped. Use 'neutral' for lines
   * safe for every creator.
   */
  readonly segments?: SegmentScope;
}

function line(
  stepId: ScriptStepId,
  variant: string,
  text: string,
  segments?: SegmentScope
): ScriptLine {
  return {
    key: `${stepId}:${variant}`,
    stepId,
    variant,
    text,
    ...(segments ? { segments } : {}),
  };
}

// Ownership recovery is fixed server copy, never a promoted model line.
export const OWNERSHIP_CONFLICT_LINE = line(
  'ownership_conflict',
  'v1',
  'This artist already has a Jovie profile. Sign in with the original account or use the verified profile claim flow.'
);

export const ACCOUNT_ARTIST_CONFLICT_LINE = line(
  'ownership_conflict',
  'account_has_different_artist',
  'This account is already linked to a different Spotify artist. Continue with that artist, or sign out to set up a separate account.'
);

export const SCRIPT_LINES: readonly ScriptLine[] = [
  line('greet', 'v3', ONBOARDING_OPENER_PRIMARY),
  line(
    'greet',
    'v4',
    "I'm Jovie. Sign up and this chat sticks with you. What's the work right now?"
  ),

  line(
    'get_artist',
    'v3',
    'First, pull up the Spotify artist so we use real numbers. Pick below.'
  ),
  line(
    'get_artist',
    'v5',
    'Search Spotify for the act, then pick the matching row.'
  ),

  // Before ownership verified: "this artist", not "you". The handle card
  // ships in the same turn, so the line points at it. No pipeline words
  // ("enrichment", "(source: …)"): the rail already shows the Spotify source.
  line(
    'confirm_artist',
    'v5',
    'Found {name} on Spotify: {followers} followers. Confirm the handle for this page below.'
  ),
  line(
    'confirm_artist',
    'v6',
    '{name} is the match, with {followers} Spotify followers. Lock in the handle below.'
  ),
  // Handle-by-default: match fills the handle; Keep is the only required action.
  line(
    'confirm_artist',
    'v7',
    'Found {name} on Spotify: {followers} followers. Keep the handle below when it looks right.'
  ),

  line(
    'confirm_artist_no_data',
    'v4',
    'Locked the match. Spotify is slow to send the counts, so we keep moving without them. Confirm the handle below.'
  ),
  line(
    'confirm_artist_no_data',
    'v5',
    'Locked the match. Spotify is slow to send the counts, so we keep moving without them. Keep the handle below when it looks right.'
  ),

  line(
    'handle',
    'v3',
    'Checking @{handle} now. This is the public link for the profile.'
  ),
  line(
    'handle',
    'v4',
    '@{handle} is ready from the match. Keep it, or Change Handle.'
  ),

  // Legacy mid-flight social card (deferred after Keep for new sessions).
  line(
    'attach_social',
    'v1',
    'Handle locked. Paste the link to one public profile you post on, like Instagram or TikTok.'
  ),

  line(
    'ask_audience',
    'v3',
    'One thing before routing: roughly how big is the audience? Under 500, a few thousand, more?'
  ),

  line(
    'instant_access',
    'v3',
    'You clear the bar. Checkout takes about a minute. The free tier is available if you want to start there.'
  ),

  line(
    'golden_path_admitted',
    'v1',
    'You clear the bar. Your profile goes live once we confirm it is you, and it stays private and yours to edit until then. Checkout takes about a minute and paying does not change that. The free tier is available if you want to start there.'
  ),

  line(
    'signup_undecided',
    'v1',
    'Sign in to continue with your artist profile.'
  ),
  line('waitlist', 'v4', ONBOARDING_WAITLIST_RECEIPT),

  // Signed-in visitors have nothing to sign up for (JOV-17919).
  line(
    'waitlist_signed_in',
    'v1',
    "You're signed in, so I'm saving your request now. If anything is missing, the card below asks for it."
  ),

  line(
    'done',
    'v3',
    'Next step is the card above. Take it when ready. Nothing else needed from this chat.'
  ),

  OWNERSHIP_CONFLICT_LINE,
  ACCOUNT_ARTIST_CONFLICT_LINE,

  // System-1 answer sets (JOV-9627). Fixed copy for the questions visitors
  // actually ask; the classifier picks the key, no model writes a word.
  line(
    'clarify',
    'v1',
    'Give me the artist name, or paste the Spotify link. I will take it from there.',
    MUSIC_SEGMENTS
  ),
  line(
    'clarify',
    'v2',
    'Tell me your name, or paste a link to your work. I will take it from there.',
    'neutral'
  ),
  line(
    'faq_what',
    'v1',
    'Jovie builds an artist profile from your Spotify data and keeps it current. Pick the artist, claim a handle, and the page takes shape.',
    MUSIC_SEGMENTS
  ),
  line(
    'faq_what',
    'v2',
    'Jovie builds your profile from the accounts you connect and keeps it current. Claim a handle, and the page takes shape.',
    'neutral'
  ),
  line(
    'faq_price',
    'v1',
    'Starting is free. Paid plans come after the profile exists, and nothing in this chat charges a card.'
  ),
  line(
    'faq_time',
    'v1',
    'Four short steps: pick the artist, lock a handle, attach one account, then see the result.'
  ),
  line(
    'faq_ownership',
    'v1',
    'Nothing goes live until we confirm it is you. Until then the page stays private.'
  ),
  line(
    'faq_spotify',
    'v1',
    'Spotify gives us the real catalog and counts, so we start there. Pick the closest match.'
  ),

  line(
    'stream_error',
    'v3',
    'Lost the thread mid-sentence. Say that again and we pick it up.'
  ),
] as const;

/** All lines for one step, in declaration order. */
export function linesForStep(stepId: ScriptStepId): readonly ScriptLine[] {
  return SCRIPT_LINES.filter(scriptLine => scriptLine.stepId === stepId);
}

/** Stable 32-bit hash of the onboarding session id (variant assignment). */
export function hashSessionId(sessionId: string): number {
  let hash = 0;
  for (const char of sessionId) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash;
}

/**
 * Stable per-conversation variant pick: one visitor sees one variant for a
 * given step across retries, while variants spread across visitors — which is
 * what conversion attribution needs.
 */
export function pickLine(stepId: ScriptStepId, sessionId: string): ScriptLine {
  const candidates = linesForStep(stepId);
  if (candidates.length === 0) {
    throw new Error(`No script lines defined for step ${stepId}`);
  }
  const picked = candidates[hashSessionId(sessionId) % candidates.length];
  if (!picked) {
    throw new Error(`Variant pick failed for step ${stepId}`);
  }
  return picked;
}

export const SCRIPT_STEP_IDS: readonly ScriptStepId[] = [
  'greet',
  'get_artist',
  'confirm_artist',
  'confirm_artist_no_data',
  'handle',
  'attach_social',
  'ask_audience',
  'instant_access',
  'golden_path_admitted',
  'signup_undecided',
  'waitlist',
  'waitlist_signed_in',
  'done',
  'stream_error',
  'ownership_conflict',
  'clarify',
  'faq_what',
  'faq_price',
  'faq_time',
  'faq_ownership',
  'faq_spotify',
];

export function isScriptStepId(value: string): value is ScriptStepId {
  return (SCRIPT_STEP_IDS as readonly string[]).includes(value);
}

/** Mid-stream error line (used as the `onError` text — no SSE swap possible). */
export const STREAM_ERROR_LINE = SCRIPT_LINES.find(
  scriptLine => scriptLine.stepId === 'stream_error'
) as ScriptLine;

export function formatFollowers(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(count);
}

/** Fill `{name}` / `{followers}` / `{handle}` slots. */
export function renderLine(
  scriptLine: ScriptLine,
  slots: { name?: string | null; followers?: number | null; handle?: string }
): string {
  return scriptLine.text
    .replaceAll('{name}', slots.name ?? 'This artist')
    .replaceAll(
      '{followers}',
      slots.followers != null ? formatFollowers(slots.followers) : 'unknown'
    )
    .replaceAll('{handle}', slots.handle ?? 'handle');
}

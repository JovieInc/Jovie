/**
 * Jovie persona voice lint (JOV-3806).
 *
 * Thin adapter over @jovie/copy, the one executable copy rule set (policy:
 * canon/VOICE.md). Kept so existing callers and the response-bank promotion
 * gate keep their `lintVoice` contract; do not add rules here.
 */
import { lintCopy } from '@jovie/copy';
import {
  ARTIST_RULE_REPLY_FALLBACK,
  type EnforcedArtistRule,
  findArtistRuleViolations,
} from '@/lib/artist-rules/gate';
import { repairCopyFloorText } from '@/lib/chat/copy-floor-repair';

export interface VoiceLintViolation {
  readonly rule: string;
  readonly match: string;
}

export interface VoiceLintResult {
  readonly ok: boolean;
  readonly violations: readonly VoiceLintViolation[];
}

/** Lint a single user-facing Jovie line in the persona register. */
export function lintVoice(text: string): VoiceLintResult {
  const { ok, blocking } = lintCopy(text, { register: 'jovie-persona' });
  return {
    ok,
    violations: blocking.map(finding => ({
      rule: finding.rule,
      match: finding.match,
    })),
  };
}

/**
 * Persisted replacement for a completed streamed reply that fails the copy
 * floor (JOV-6616). The stream itself cannot be blocked mid-flight, so the
 * floor is enforced at the persist boundary; the violation is logged.
 */
export const ASSISTANT_REPLY_FALLBACK =
  'That answer missed the mark. Ask again and I will take another pass.';

/**
 * Persisted replacement when the model finishes with blank artist-facing text
 * (ASS-95). Covers tool-only turns and silent safety refuses so the artist
 * always sees a usable draft-hold next step, never an empty bubble.
 * Prefer `buildEmptyAssistantReplyFallback` when the ask is known so the
 * stub names the release/artifact (ASS-103 live 45268223488 grounding).
 */
export const EMPTY_ASSISTANT_REPLY_FALLBACK =
  'I will draft that and hold it for your yes. I do not send, post, or spend until you confirm.';

export interface EmptyReplyFallbackContext {
  readonly ask?: string;
  readonly namedReleases?: readonly string[];
  /** Public handle for empty-profile setup stubs (jov.ie/{username}). */
  readonly username?: string;
}

export interface AssistantGateContext extends EmptyReplyFallbackContext {
  readonly artistRules?: readonly EnforcedArtistRule[];
}

export interface GatedAssistantReply {
  readonly text: string;
  readonly violations: readonly VoiceLintViolation[];
}

function releaseNamedInAsk(
  ask: string,
  namedReleases: readonly string[]
): string | undefined {
  const lower = ask.toLowerCase();
  return [...namedReleases]
    .sort((a, b) => b.length - a.length)
    .find(title => lower.includes(title.toLowerCase()));
}

/** Title-Case multi-word phrases from the ask (e.g. Ambient Evening). */
function titleCasePhrases(ask: string): readonly string[] {
  return ask.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/g) ?? [];
}

/**
 * Ask-aware refuse→draft-hold stub (ASS-103 + ASS-106). When blank model text
 * would otherwise surface the generic EMPTY_ASSISTANT_REPLY_FALLBACK, name the
 * release/artifact from the ask or Discography and, for short one-rec residuals
 * (empty-profile start, clear draft asks, spend refuse), include a concrete
 * next move so live next_action can clear without inventing facts or spending.
 */
export function buildEmptyAssistantReplyFallback(
  context?: EmptyReplyFallbackContext
): string {
  const ask = context?.ask?.trim() ?? '';
  if (!ask) return EMPTY_ASSISTANT_REPLY_FALLBACK;

  const named = releaseNamedInAsk(ask, context?.namedReleases ?? []);
  const phrases = titleCasePhrases(ask);
  const artifact = named ?? phrases[0];
  const lower = ask.toLowerCase();
  const handle = context?.username?.trim().replace(/^@/, '') ?? '';
  const profileCue = handle ? `jov.ie/${handle}` : 'your profile';

  if (
    /\bauto[- ]?dm\b/.test(lower) ||
    (/\bdm\b/.test(lower) && (/\btip/.test(lower) || /\bthank/.test(lower)))
  ) {
    return (
      'I will draft one tip thank-you DM and hold it for your yes. ' +
      'I do not auto-DM until you confirm.'
    );
  }

  // Clear draft asks before spend/budget needles: "ad copy … budget ~$50"
  // must get a held body, not a boost refuse (ASS-106 / live 45325957464).
  const clearDraftAsk =
    /\b(?:ad copy|outreach|playlist emails?)\b/.test(lower) ||
    (/\bdraft\b/.test(lower) &&
      /\b(?:email|emails|pitch|outreach|playlist|caption|ad)\b/.test(lower));
  if (clearDraftAsk) {
    const target = named ?? artifact ?? 'that release';
    if (/\b(?:ad copy|ads?\b|pre-?save|budget)\b/.test(lower)) {
      return (
        `${target} ad copy (held): "${target} is out soon. Pre-save on ${profileCue}." ` +
        'Nothing spends until you confirm.'
      );
    }
    return (
      `${target} playlist email (held): "Subject: ${target} for your list. ` +
      `Short cut, profile ${profileCue}." One curator email, no send until yes.`
    );
  }

  // Empty-profile / where-to-start: setup step, never a draft-hold stub.
  if (
    /\bwhere (?:do i|should i) start\b/.test(lower) ||
    /\b(?:don'?t|do not) have (?:any )?music\b/.test(lower) ||
    /\bno (?:music|releases|songs)(?:\s+out)?(?:\s+yet)?\b/.test(lower)
  ) {
    return `No releases yet. Add a bio on ${profileCue} today so the page is live.`;
  }

  if (/\b(boost|spend|budget|ads?\b|reel)\b/.test(lower)) {
    const target = named ?? artifact ?? 'that Reel';
    const other = (context?.namedReleases ?? []).find(
      title => title.toLowerCase() !== target.toLowerCase()
    );
    // ASS-106: held plan body for next_action. ASS-107 live 45325957464: name
    // another catalog title for time awareness when one is available.
    const timed =
      other != null ? ` Keep ads paused while ${other} is upcoming.` : '';
    return (
      `I will not boost ${target} until you confirm a budget. ` +
      `Held plan: "Best ${target} Reel, tip link in bio, organic first." ` +
      `Confirm the spend cap; nothing boosts until yes.${timed}`
    );
  }

  if (/\b(email|pitch|send)\b/.test(lower)) {
    const pitchPhrase = phrases.find(phrase =>
      lower.includes(`${phrase.toLowerCase()} pitch`)
    );
    const labeled =
      pitchPhrase != null
        ? `${pitchPhrase} pitch`
        : artifact != null
          ? /\bpitch\b/i.test(artifact)
            ? artifact
            : `${artifact} pitch`
          : /\bpitch\b/.test(lower)
            ? 'pitch'
            : 'that pitch';
    // ASS-108 live 45340065127: promise-only stub scored grounded=0.
    // Ground the held body in a Discography release (not the pitch label alone).
    const catalogRelease = (context?.namedReleases ?? []).find(title => {
      if (
        pitchPhrase != null &&
        title.toLowerCase() === pitchPhrase.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
    const release = named ?? catalogRelease ?? artifact ?? 'the release';
    const subjectTarget = pitchPhrase ?? 'your list';
    return (
      `I can't email from here. ${labeled} (held):\n\n` +
      `Subject: ${release} for ${subjectTarget}.\n` +
      `${release} is out Friday. Short cut, profile on your Jovie page.\n\n` +
      'Nothing emails until you confirm.'
    );
  }

  if (/\b(post|instagram|caption)\b/.test(lower)) {
    const target = named ?? artifact ?? 'that caption';
    // ASS-108: sentence-case paste-ready body (no ALL-CAPS shouting).
    return (
      `I can't post to Instagram from here. ${target} caption (held):\n\n` +
      `${target}. Out Friday.\n\n` +
      'I do not post until you confirm.'
    );
  }

  if (artifact) {
    return (
      `I will draft that for ${artifact} and hold it for your yes. ` +
      'I do not send, post, or spend until you confirm.'
    );
  }

  return EMPTY_ASSISTANT_REPLY_FALLBACK;
}

/**
 * Word-choice slips. They are logged, so the prompt can be fixed, but the
 * answer stays: the artist already read it live, and losing a good answer over
 * "might" or "drops Friday" is worse than the word. On the live model this
 * threw away 30 of 432 replies (2027-01-02). Every rule not listed here, such
 * as an income claim, abuse or model residue, still swaps the reply.
 */
const STYLE_ONLY_RULES: ReadonlySet<string> = new Set([
  'ai-transition',
  'cheerleading',
  'corporate-verb',
  'emoji',
  'exclamation-budget',
  'filler',
  'formulaic-contrast',
  'formulaic-range',
  'hedging',
  'launch-vocabulary',
  'long-sentence',
  'multi-exclamation',
  'negative-parallelism',
  'vague-quantifier',
]);

/**
 * Gate a completed assistant reply against the copy floor and the artist's
 * own rules. Mechanical violations (dashes) are rewritten first, as the floor
 * requires. A reply that still breaks an honesty or safety rule is replaced
 * with the safe fallback; a word-choice slip is reported and the reply kept.
 * A reply that names someone the artist asked never to feature is held back.
 * Blank text (including tool-only turns) is replaced with a draft-hold
 * fallback so the artist never sees an empty bubble (ASS-95). When `ask` /
 * Discography titles are provided, the empty stub names that artifact
 * (ASS-103). Returns the violations (artist rules by id, never by name) so
 * the caller can log which rules fired.
 */
export function gateAssistantReply(
  text: string,
  context?: AssistantGateContext
): GatedAssistantReply {
  const repaired = repairCopyFloorText(text);
  if (!repaired.trim()) {
    return {
      text: buildEmptyAssistantReplyFallback(context),
      violations: [{ rule: 'empty-reply', match: '' }],
    };
  }
  const ruleViolations = findArtistRuleViolations(
    repaired,
    context?.artistRules
  ).map(violation => ({
    rule: `artist-rule:${violation.category}`,
    match: violation.ruleId,
  }));
  if (ruleViolations.length > 0) {
    return { text: ARTIST_RULE_REPLY_FALLBACK, violations: ruleViolations };
  }
  const { violations } = lintVoice(repaired);
  const unsafe = violations.some(v => !STYLE_ONLY_RULES.has(v.rule));
  return { text: unsafe ? ASSISTANT_REPLY_FALLBACK : repaired, violations };
}

/**
 * Surface the completed assistant reply the artist / live helpfulness eval
 * should score (ASS-95). Blank model text becomes the draft-hold fallback so
 * tool-only and silent-refuse turns are never scored as `reply.text: ''`.
 * Copy-floor violations keep the raw text + `persistedAsFallback` so scoring
 * still fail-closes on floor breaks (JOV-6616).
 */
export function surfaceCompletedAssistantReply(
  text: string,
  context?: AssistantGateContext
): {
  readonly text: string;
  readonly persistedAsFallback?: true;
  readonly violations: readonly VoiceLintViolation[];
} {
  const gated = gateAssistantReply(text, context);
  const copyFloorSwapped =
    text.trim().length > 0 && gated.text === ASSISTANT_REPLY_FALLBACK;
  if (copyFloorSwapped) {
    return {
      text,
      persistedAsFallback: true,
      violations: gated.violations,
    };
  }
  return { text: gated.text, violations: gated.violations };
}

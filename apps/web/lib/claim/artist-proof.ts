/**
 * How an artist proves a claim is theirs: they put a code in a bio only their
 * team can edit, tell us it is there, and a person looks. Nothing here
 * approves, rejects, publishes or refunds; that stays with the reviewer.
 *
 * The code lives on the claim record, so it belongs to one profile, one
 * account and one Spotify artist, and a new code replaces the old one.
 *
 * Pure module: no I/O.
 */
import { CLAIM_REJECTION_REFUND_LINE } from '@/lib/billing/offer/claim-rejection';
import {
  type ClaimVerificationRecord,
  PROOF_PLACES,
  type ProofPlace,
} from './claim-verification';
import { isReachHold } from './reach-hold';

const DAY_MS = 86_400_000;
export const PROOF_CODE_LIFETIME_MS = 14 * DAY_MS;
/** Tim reviews within 24 hours of the artist sending proof (2026-12-23). */
export const PROOF_REVIEW_MS = DAY_MS;

export type ArtistProofStage =
  | 'proof_needed'
  | 'being_checked'
  | 'more_proof_needed'
  | 'approved'
  | 'not_confirmed';

/** What the artist sees, or null when their claim asks nothing of them. */
export function artistProofStage(
  record: ClaimVerificationRecord | null
): ArtistProofStage | null {
  if (!record || isReachHold(record)) return null;
  switch (record.status) {
    case 'pending_verification':
      if (record.proofSentAt) return 'being_checked';
      return record.moreProofRequestedAt ? 'more_proof_needed' : 'proof_needed';
    case 'verified':
      return 'approved';
    case 'rejected':
      return 'not_confirmed';
    default:
      return null;
  }
}

/** The code the artist can use now, or null when they need a new one. */
export function activeProofCode(
  record: ClaimVerificationRecord,
  now: Date
): { readonly code: string; readonly expiresAt: Date } | null {
  if (record.status !== 'pending_verification' || !record.proofCode) {
    return null;
  }
  // Codes from before issue times were stored date from the request.
  const issuedAt = Date.parse(record.proofCodeIssuedAt ?? record.requestedAt);
  const expiresAt = issuedAt + PROOF_CODE_LIFETIME_MS;
  return expiresAt > now.getTime()
    ? { code: record.proofCode, expiresAt: new Date(expiresAt) }
    : null;
}

/** A new code cancels the old one, and any proof sent with it. */
export function withNewProofCode(
  record: ClaimVerificationRecord,
  code: string,
  now: Date
): ClaimVerificationRecord | null {
  if (record.status !== 'pending_verification' || isReachHold(record)) {
    return null;
  }
  const { proofPlace: _place, proofSentAt: _sentAt, ...rest } = record;
  return { ...rest, proofCode: code, proofCodeIssuedAt: now.toISOString() };
}

export function isProofPlace(value: unknown): value is ProofPlace {
  return (PROOF_PLACES as readonly unknown[]).includes(value);
}

/**
 * The artist says the code is in place. They must name the code they used, so
 * a stale tab cannot send a cancelled one. Sending twice keeps the first time.
 */
export function withProofSent(
  record: ClaimVerificationRecord,
  input: {
    readonly code: string;
    readonly place: ProofPlace;
    readonly now: Date;
  }
): ClaimVerificationRecord | null {
  if (isReachHold(record)) return null;
  if (activeProofCode(record, input.now)?.code !== input.code) return null;
  return {
    ...record,
    proofPlace: input.place,
    proofSentAt: record.proofSentAt ?? input.now.toISOString(),
  };
}

/** A reviewer needs more: the old code is spent and a new one is issued. */
export function withMoreProofRequested(
  record: ClaimVerificationRecord,
  code: string,
  now: Date
): ClaimVerificationRecord | null {
  if (!record.proofSentAt) return null;
  const next = withNewProofCode(record, code, now);
  return next && { ...next, moreProofRequestedAt: now.toISOString() };
}

/** True while the 24-hour promise can still be kept. */
export function isProofReviewOnTime(
  record: ClaimVerificationRecord,
  now: Date
): boolean {
  return (
    record.proofSentAt !== undefined &&
    now.getTime() < Date.parse(record.proofSentAt) + PROOF_REVIEW_MS
  );
}

/** Six hours before the promise runs out, for a proof not reminded about yet. */
export const PROOF_REMINDER_LEAD_MS = 6 * 3_600_000;

export function isProofReminderDue(
  record: ClaimVerificationRecord,
  now: Date
): boolean {
  return (
    record.status === 'pending_verification' &&
    record.proofSentAt !== undefined &&
    record.proofReminderFor !== record.proofSentAt &&
    now.getTime() >=
      Date.parse(record.proofSentAt) + PROOF_REVIEW_MS - PROOF_REMINDER_LEAD_MS
  );
}

export const PROOF_PLACE_LABELS: Readonly<Record<ProofPlace, string>> = {
  spotify_bio: 'Spotify bio',
  instagram_bio: 'Instagram bio',
  x_bio: 'X bio',
  tiktok_bio: 'TikTok bio',
  facebook_bio: 'Facebook bio',
};

/** What the reviewer reads on the card. Empty until the artist takes part. */
export function proofReviewLines(record: ClaimVerificationRecord): string[] {
  if (!record.proofCode || !(record.proofCodeIssuedAt || record.proofSentAt)) {
    return [];
  }
  const asked = record.moreProofRequestedAt
    ? `We asked for more proof ${record.moreProofRequestedAt}. `
    : '';
  if (!record.proofSentAt || !record.proofPlace) {
    return [
      `${asked}The artist has a code but has not told us it is in place. Their 24 hours have not started.`,
    ];
  }
  const due = new Date(Date.parse(record.proofSentAt) + PROOF_REVIEW_MS);
  return [
    `${asked}Proof sent ${record.proofSentAt}. Decide by ${due.toISOString()}.`,
    `Look for ${record.proofCode} in their ${PROOF_PLACE_LABELS[record.proofPlace]}.${
      record.proofPlace === 'spotify_bio'
        ? ''
        : ' It counts only if the artist on Spotify links to that account.'
    }`,
  ];
}

const REVIEW_TIME = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Los_Angeles',
});

/**
 * The same proof on the face of the card, which shows these and not the body.
 * Empty until the artist takes part.
 */
export function proofReviewFacts(record: ClaimVerificationRecord): string[] {
  if (!record.proofCode || !(record.proofCodeIssuedAt || record.proofSentAt)) {
    return [];
  }
  if (!record.proofSentAt || !record.proofPlace) {
    return [
      record.moreProofRequestedAt
        ? 'We asked for more proof. Nothing new to check yet.'
        : 'The artist has a code but has not told us it is in place.',
    ];
  }
  const due = new Date(Date.parse(record.proofSentAt) + PROOF_REVIEW_MS);
  const refunds = record.paidAt !== null && !record.paymentReversedAt;
  return [
    `Look for ${record.proofCode} in their ${PROOF_PLACE_LABELS[record.proofPlace]}.${
      record.proofPlace === 'spotify_bio'
        ? ''
        : ' Their Spotify artist page must link to it.'
    }`,
    `Decide by ${REVIEW_TIME.format(due)} Pacific.`,
    ...(refunds ? [CLAIM_REJECTION_REFUND_LINE] : []),
  ];
}

/** True for a claim card that is waiting on us to check sent proof. */
export function cardAwaitsProofReview(body: string): boolean {
  return /^(We asked for more proof \S+ )?Proof sent /m.test(body);
}

/** Characters each bio holds. */
const PROOF_PLACE_LIMITS: Readonly<Record<ProofPlace, number>> = {
  spotify_bio: 1500,
  instagram_bio: 150,
  x_bio: 160,
  tiktok_bio: 80,
  facebook_bio: 101,
};

/** So an artist who was tricked into pasting the line can tell. */
export const PROOF_WARNING = "Didn't start this claim? Don't post this.";

/**
 * Text to paste, as long as the picked bio allows. It carries the warning
 * where that fits. Where it doesn't, the screen has to show the warning.
 */
export function proofPasteText(
  handle: string,
  code: string,
  place: ProofPlace
): string {
  const short = `Jovie claim for jov.ie/${handle}: ${code}`;
  const fits = (text: string) => text.length <= PROOF_PLACE_LIMITS[place];
  return [`${short}. ${PROOF_WARNING}`, short].find(fits) ?? code;
}

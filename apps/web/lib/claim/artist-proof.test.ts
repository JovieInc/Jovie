import { describe, expect, it } from 'vitest';
import { USERNAME_MAX_LENGTH } from '@/lib/validation/username-core';
import {
  activeProofCode,
  artistProofStage,
  isProofReviewOnTime,
  PROOF_WARNING,
  proofPasteText,
  withMoreProofRequested,
  withNewProofCode,
  withProofSent,
} from './artist-proof';
import {
  buildClaimVerificationRequest,
  type ClaimVerificationRecord,
  isRecordBlockingPublication,
} from './claim-verification';
import { generateProofCode } from './proof-code';

const DAY = 86_400_000;
const start = new Date('2026-12-21T08:00:00.000Z');
const after = (ms: number) => new Date(start.getTime() + ms);
const CODE = generateProofCode();
const claim = withNewProofCode(
  buildClaimVerificationRequest({
    spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
    artistName: 'Mid Artist',
    reach: 3_200,
    paid: false,
    proofOnly: true,
    now: start,
  }),
  CODE,
  start
) as ClaimVerificationRecord;
const send = (record: ClaimVerificationRecord, code: string, now = start) =>
  withProofSent(record, { code, place: 'spotify_bio', now });
const sent = send(claim, CODE) as ClaimVerificationRecord;

describe('proof codes', () => {
  it('accepts a code for 14 days, then only asks for a new one', () => {
    expect(activeProofCode(claim, after(14 * DAY - 1))?.code).toBe(CODE);
    expect(activeProofCode(claim, after(14 * DAY))).toBeNull();
    expect(send(claim, CODE, after(14 * DAY))).toBeNull();
    expect(artistProofStage(claim)).toBe('proof_needed');
  });

  it('cancels the old code and what was sent with it', () => {
    const next = withNewProofCode(sent, 'jovie-verify-new', after(DAY));

    expect(artistProofStage(next)).toBe('proof_needed');
    expect(send(next!, CODE, after(DAY))).toBeNull();
    expect(send(next!, 'jovie-verify-new', after(DAY))).not.toBeNull();
  });

  it("refuses another claim's code", () => {
    const impostor = withNewProofCode(claim, generateProofCode(), start);

    expect(send(impostor!, CODE)).toBeNull();
  });

  it.each(['verified', 'rejected', 'taken_down'] as const)(
    'gives a %s claim no code to use or replace',
    status => {
      const decided = { ...claim, status };

      expect(activeProofCode(decided, start)).toBeNull();
      expect(withNewProofCode(decided, CODE, start)).toBeNull();
      expect(send(decided, CODE)).toBeNull();
    }
  );

  it('names Jovie and the page in the text to paste', () => {
    const text = proofPasteText('mid', CODE, 'instagram_bio');

    expect(text).toContain('Jovie');
    expect(text).toContain('jov.ie/mid');
    expect(text).toContain(CODE);
    expect(text).toContain(PROOF_WARNING);
  });

  it.each([
    ['spotify_bio', 1500],
    ['instagram_bio', 150],
    ['x_bio', 160],
    ['tiktok_bio', 80],
    ['facebook_bio', 101],
  ] as const)('fits a %s, even for the longest handle', (place, limit) => {
    const handle = 'a'.repeat(USERNAME_MAX_LENGTH);
    const text = proofPasteText(handle, CODE, place);

    expect(text.length).toBeLessThanOrEqual(limit);
    expect(text).toContain(`jov.ie/${handle}`);
    expect(text.endsWith(CODE) || text.includes(PROOF_WARNING)).toBe(true);
  });

  it('falls back to the code alone when nothing longer fits', () => {
    expect(proofPasteText('a'.repeat(60), CODE, 'tiktok_bio')).toBe(CODE);
  });
});

describe('sending proof', () => {
  it('starts the review without approving or publishing anything', () => {
    expect(artistProofStage(sent)).toBe('being_checked');
    expect(sent.status).toBe('pending_verification');
    expect(isRecordBlockingPublication(sent)).toBe(true);
  });

  it('keeps the first time when sent twice', () => {
    expect(send(sent, CODE, after(DAY))?.proofSentAt).toBe(start.toISOString());
  });

  it('keeps the 24-hour promise only while it can still be true', () => {
    expect(isProofReviewOnTime(claim, start)).toBe(false);
    expect(isProofReviewOnTime(sent, after(DAY - 1))).toBe(true);
    expect(isProofReviewOnTime(sent, after(DAY))).toBe(false);
  });
});

describe('asking for more proof', () => {
  it('spends the old code and restarts the clock on the next one', () => {
    const asked = withMoreProofRequested(sent, 'jovie-verify-2', after(DAY));

    expect(artistProofStage(asked)).toBe('more_proof_needed');
    expect(send(asked!, CODE, after(DAY))).toBeNull();
    const again = send(asked!, 'jovie-verify-2', after(2 * DAY));
    expect(artistProofStage(again)).toBe('being_checked');
    expect(again?.proofSentAt).toBe(after(2 * DAY).toISOString());
  });

  it('needs proof to have been sent first', () => {
    expect(withMoreProofRequested(claim, CODE, start)).toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { deriveSecret, signPayload } from '@/lib/email/hmac-token';
import { signTodayReview, verifyTodayReview } from './review-token';

vi.mock('@/lib/env-server', () => ({
  env: { RESEND_API_KEY: 'test-email-key' },
}));

const review = {
  documentId: 'ae69fd59-4ea2-4b5f-ad3d-a829eb9b74b1',
  recipientId: 'creator-123',
  verdict: 'keep',
} as const;

const issuedAt = Date.UTC(2026, 11, 6);
const expiresAt = Date.UTC(2026, 11, 20);

describe('Today review links', () => {
  it('binds the document, recipient and verdict for 14 days', () => {
    const token = signTodayReview(review, issuedAt) ?? '';
    expect(token.split('.')[1]).toHaveLength(32);
    expect(verifyTodayReview(token, expiresAt - 1)).toEqual({
      ...review,
      expiresAt,
    });
    expect(verifyTodayReview(token, expiresAt)).toBeNull();
  });

  it('rejects payload modifications, malformed tags and other token domains', () => {
    const token = signTodayReview(review, issuedAt) ?? '';
    const [, tag] = token.split('.');
    const altered = Buffer.from(
      JSON.stringify({ ...review, verdict: 'pass', expiresAt })
    ).toString('base64url');
    expect(verifyTodayReview(`${altered}.${tag}`, issuedAt)).toBeNull();
    expect(verifyTodayReview(`${token}ff`, issuedAt)).toBeNull();

    const foreign = signPayload(
      JSON.stringify({ ...review, expiresAt }),
      deriveSecret('another-domain')
    );
    expect(verifyTodayReview(foreign ?? '', issuedAt)).toBeNull();
  });
});

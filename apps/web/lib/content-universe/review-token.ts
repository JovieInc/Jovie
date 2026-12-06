import { z } from 'zod';
import { deriveSecret, signPayload, verifyToken } from '@/lib/email/hmac-token';

const DOMAIN = 'jovie:content-universe-review:v1';
const REVIEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const reviewTokenSchema = z.object({
  documentId: z.string().uuid(),
  recipientId: z.string().min(1),
  verdict: z.enum(['keep', 'pass']),
  expiresAt: z.number().int(),
});

type ReviewToken = z.infer<typeof reviewTokenSchema>;

export function signTodayReview(
  review: Omit<ReviewToken, 'expiresAt'>,
  issuedAt = Date.now()
): string | null {
  const expiresAt = issuedAt + REVIEW_WINDOW_MS;
  return signPayload(
    JSON.stringify({ ...review, expiresAt }),
    deriveSecret(DOMAIN)
  );
}

export function verifyTodayReview(
  token: string,
  now = Date.now()
): ReviewToken | null {
  // Require the complete 128-bit tag and the canonical unpadded token alphabet.
  if (!/^[A-Za-z0-9_-]+\.[a-f0-9]{32}$/.test(token)) return null;
  const payload = verifyToken(token, deriveSecret(DOMAIN));
  if (payload === null) return null;

  try {
    const result = reviewTokenSchema.safeParse(JSON.parse(payload));
    if (!result.success || result.data.expiresAt <= now) return null;
    return result.data;
  } catch {
    return null;
  }
}

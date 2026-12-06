import { isCanonicalUuid } from '@/lib/auth/profile-access';

export function encodeDocumentCursor(input: {
  readonly createdAtCursor: string;
  readonly id: string;
}) {
  return Buffer.from(
    JSON.stringify({ createdAt: input.createdAtCursor, id: input.id })
  ).toString('base64url');
}

export function decodeDocumentCursor(cursor: string | null | undefined) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as {
      createdAt?: unknown;
      id?: unknown;
    };
    const createdAt = String(parsed.createdAt);
    if (
      Number.isNaN(new Date(createdAt).getTime()) ||
      typeof parsed.id !== 'string' ||
      !isCanonicalUuid(parsed.id)
    ) {
      return null;
    }
    return { createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

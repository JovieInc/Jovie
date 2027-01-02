/**
 * A tab says which account and artist its page was opened for. The server
 * compares that claim with the session and can only refuse the request. The
 * claim is never used to choose whose data is read or written.
 */
export const PAGE_ACCOUNT_HEADER = 'x-jovie-page-account';
export const PAGE_ARTIST_HEADER = 'x-jovie-page-artist';

export type PageAccountRefusal =
  | 'account-changed'
  | 'artist-changed'
  | 'page-account-missing';

const DIGEST_PREFIX = 'JOVIE_PAGE_ACCOUNT;';

const MESSAGES: Record<PageAccountRefusal, string> = {
  'account-changed':
    'This page was opened for a different account. Nothing was saved.',
  'artist-changed':
    'This page was opened for a different artist. Nothing was saved.',
  'page-account-missing':
    'This page is out of date. Nothing was saved. Reload it to continue.',
};

/** Next.js hides server action messages in production but keeps the digest. */
export class PageAccountRefusedError extends Error {
  readonly digest: string;
  constructor(readonly reason: PageAccountRefusal) {
    super(MESSAGES[reason]);
    this.name = 'PageAccountRefusedError';
    this.digest = `${DIGEST_PREFIX}${reason}`;
  }
}

export function findPageAccountRefusal(
  responseBody: string
): PageAccountRefusal | null {
  const reasons = Object.keys(MESSAGES) as PageAccountRefusal[];
  return (
    reasons.find(reason =>
      responseBody.includes(`${DIGEST_PREFIX}${reason}`)
    ) ?? null
  );
}

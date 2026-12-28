import 'server-only';

import { headers } from 'next/headers';
import {
  PAGE_ACCOUNT_HEADER,
  PAGE_ARTIST_HEADER,
  PageAccountRefusedError,
} from './page-account-contract';

interface SessionArtist {
  readonly id: string;
  readonly isClaimed: boolean | null;
}

/**
 * Refuse a request sent by a page that was opened for someone else.
 *
 * Server actions only come from our own pages, so one without a page account
 * is refused rather than treated as checked. Page loads and API callers send
 * no server action id and have no page to compare; they pass through unchecked.
 *
 * An artist is refused only while the page's artist is still a claimed artist
 * on this account. A page opened before the account had an artist, or for a
 * reservation that approval or a claim replaced, keeps working.
 */
export async function assertPageAccount(session: {
  readonly accountId: string | null;
  readonly artistId: string | null;
  readonly artists: readonly SessionArtist[];
}): Promise<void> {
  const requestHeaders = await headers();
  const pageAccountId = requestHeaders.get(PAGE_ACCOUNT_HEADER);

  if (!pageAccountId) {
    if (requestHeaders.has('next-action')) {
      throw new PageAccountRefusedError('page-account-missing');
    }
    return;
  }

  if (pageAccountId !== session.accountId) {
    throw new PageAccountRefusedError('account-changed');
  }

  const pageArtistId = requestHeaders.get(PAGE_ARTIST_HEADER);
  if (
    pageArtistId &&
    pageArtistId !== session.artistId &&
    session.artists.some(
      artist => artist.id === pageArtistId && artist.isClaimed
    )
  ) {
    throw new PageAccountRefusedError('artist-changed');
  }
}

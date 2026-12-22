import 'server-only';

import {
  hashLibrarySharePassphrase,
  verifyLibrarySharePassphrase,
} from '@/lib/library-share/passphrase';
import {
  signEnvelope,
  verifyEnvelope,
} from '@/lib/security/signed-envelope.server';

export const RIDER_LINK_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RIDER_ACCESS_COOKIE_TTL_MS = 30 * 60 * 1000;
export const RIDER_ACCESS_COOKIE_PREFIX = 'jovie_rider_';

export const hashRiderPassword = hashLibrarySharePassphrase;
export const verifyRiderPassword = verifyLibrarySharePassphrase;

export const createRiderLinkToken = (profileId: string) =>
  signEnvelope('rider-link', profileId, RIDER_LINK_TOKEN_TTL_MS);

export const verifyRiderLinkToken = (
  profileId: string,
  token: string | null | undefined
) => verifyEnvelope('rider-link', profileId, token);

export const riderAccessCookieName = (profileId: string) =>
  `${RIDER_ACCESS_COOKIE_PREFIX}${profileId}`;

export const createRiderAccessCookieValue = (profileId: string) =>
  signEnvelope('rider-access', profileId, RIDER_ACCESS_COOKIE_TTL_MS);

export const verifyRiderAccessCookieValue = (
  profileId: string,
  value: string | null | undefined
) => verifyEnvelope('rider-access', profileId, value);

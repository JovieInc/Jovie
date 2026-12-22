import 'server-only';

import { cookies } from 'next/headers';
import {
  signEnvelope,
  verifyEnvelope,
} from '@/lib/security/signed-envelope.server';
import { LIBRARY_SHARE_DROP_COOKIE } from './constants';

export const LIBRARY_SHARE_DROP_ACCESS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Binding the hash revokes old unlocks when the passphrase changes. */
const accessSubject = (token: string, passphraseHash: string) =>
  `${token}:${passphraseHash}`;

export const createLibraryShareDropAccessCookieValue = (
  token: string,
  passphraseHash: string
) =>
  signEnvelope(
    'library-share-drop',
    accessSubject(token, passphraseHash),
    LIBRARY_SHARE_DROP_ACCESS_TTL_MS
  );

/** Whether this request carries a signed unlock for the drop. */
export async function hasLibraryShareDropCookieFor(
  token: string,
  passphraseHash: string
): Promise<boolean> {
  const cookieStore = await cookies();
  return verifyEnvelope(
    'library-share-drop',
    accessSubject(token, passphraseHash),
    cookieStore.get(LIBRARY_SHARE_DROP_COOKIE)?.value
  );
}

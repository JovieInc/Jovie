import 'server-only';

import {
  signEnvelope,
  verifyEnvelope,
} from '@/lib/security/signed-envelope.server';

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

export const verifyLibraryShareDropAccessCookieValue = (
  token: string,
  passphraseHash: string,
  value: string | null | undefined
) =>
  verifyEnvelope(
    'library-share-drop',
    accessSubject(token, passphraseHash),
    value
  );

import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env-server';

const MAX_LINK_AGE_MS = 10 * 60 * 1000;

function sign(profileId: string, versionId: string, expiresAt: number) {
  if (!env.URL_ENCRYPTION_KEY)
    throw new Error('Photo link signing key unavailable');
  return createHmac('sha256', env.URL_ENCRYPTION_KEY)
    .update(`jovie-private-photo/v1\0${profileId}\0${versionId}\0${expiresAt}`)
    .digest();
}

export function createPhotoMediaProof(profileId: string, versionId: string) {
  const expiresAt = Date.now() + MAX_LINK_AGE_MS;
  return {
    expiresAt: new Date(expiresAt).toISOString(),
    proof: `${expiresAt}.${sign(profileId, versionId, expiresAt).toString('hex')}`,
  };
}

export function verifyPhotoMediaProof(
  profileId: string,
  versionId: string,
  proof: string
) {
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(proof);
  if (!match?.[2]) return false;
  const expiresAt = Number(match[1]);
  const now = Date.now();
  return (
    expiresAt > now &&
    expiresAt <= now + MAX_LINK_AGE_MS &&
    timingSafeEqual(
      sign(profileId, versionId, expiresAt),
      Buffer.from(match[2], 'hex')
    )
  );
}

export function signedPhotoLink(profileId: string, versionId: string) {
  const { expiresAt, proof } = createPhotoMediaProof(profileId, versionId);
  return {
    url: `/api/mobile/v1/photos/versions/${versionId}?proof=${proof}`,
    expiresAt,
  };
}

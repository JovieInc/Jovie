import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextResponse } from 'next/server';
import { BASE_URL } from '@/constants/app';
import { env, isSecureEnv } from '@/lib/env-server';
import { resolverUrl } from './create-link';

const COOKIE = 'jovie_link_creator';
const LIFETIME_SECONDS = 90 * 24 * 60 * 60;

// Presentation only. This cookie cannot authorize a claim or edit a link.
function signature(code: string, expires: string) {
  const secret = env.URL_ENCRYPTION_KEY;
  if (!secret) return null;
  return createHmac('sha256', secret)
    .update(`jovie-link-creator/v1\0${code}\0${expires}`)
    .digest();
}

export function rememberLinkCreator(response: NextResponse, code: string) {
  const expires = String(Date.now() + LIFETIME_SECONDS * 1000);
  const proof = signature(code, expires);
  if (!proof) return;
  response.cookies.set(COOKIE, `${expires}.${proof.toString('hex')}`, {
    path: new URL(resolverUrl(code, BASE_URL)).pathname,
    httpOnly: true,
    secure: isSecureEnv(),
    sameSite: 'lax',
    maxAge: LIFETIME_SECONDS,
  });
}

export function isLinkCreatorDevice(
  code: string,
  cookies: { get(name: string): { value: string } | undefined }
) {
  const value = cookies.get(COOKIE)?.value;
  if (!value) return false;
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(value);
  if (!match?.[1] || !match[2] || Number(match[1]) <= Date.now()) return false;
  const expected = signature(code, match[1]);
  return (
    expected !== null && timingSafeEqual(expected, Buffer.from(match[2], 'hex'))
  );
}

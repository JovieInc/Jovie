import { ImageResponse } from 'next/og';
import { sanitizeMetadataText } from '@/lib/profile/metadata';
import { resolveOpaqueInternalProfileUsername } from '@/lib/profile/opaque-internal-profile-handle.server';
import { isPublicProfilePublished } from '@/lib/profile/public-profile-access';
import { readProfilePublished } from '@/lib/profile/publication-read';
import { withTimeout } from '@/lib/resilience/primitives';
import { getProfileWithLinks } from '@/lib/services/profile';
import { loadSatoshiFont, OG_SIZE } from '@/lib/share/image-utils';
import { renderProfileShareCard } from '@/lib/share/profile-card';
import { loadProfileShareImage } from '@/lib/share/profile-image';
import {
  isPrivateLaunchFixtureHandle,
  PRIVATE_LAUNCH_FIXTURE,
} from '@/lib/synthetic/private-launch-fixture.mts';
import {
  isReservedUsername,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from '@/lib/validation/username-core';

export const runtime = 'nodejs';
// An old image URL must check current publication, including after revocation.
export const revalidate = 0;
export const alt = 'Artist profile card on Jovie with photo and name';
export const size = OG_SIZE;
export const contentType = 'image/png';

const HEADERS = { 'Cache-Control': 'no-store' };

async function resolvePublicProfile(username: string) {
  if (
    username.length < USERNAME_MIN_LENGTH ||
    username.length > USERNAME_MAX_LENGTH ||
    !USERNAME_PATTERN.test(username) ||
    isReservedUsername(username) ||
    isPrivateLaunchFixtureHandle(username)
  ) {
    return null;
  }
  const decision = await resolveOpaqueInternalProfileUsername(username);
  if (decision.action === 'not_found') return null;
  const canonicalUsername =
    decision.action === 'redirect' ? decision.handle : username;
  if (isPrivateLaunchFixtureHandle(canonicalUsername)) return null;
  const [published, profile] = await Promise.all([
    readProfilePublished(canonicalUsername),
    getProfileWithLinks(canonicalUsername, {
      skipCache: true,
      throwOnError: true,
    }),
  ]);
  return published &&
    profile &&
    profile.id !== PRIVATE_LAUNCH_FIXTURE.profileId &&
    isPublicProfilePublished(profile.isPublic)
    ? profile
    : null;
}

export default async function Image({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  let profile: Awaited<ReturnType<typeof resolvePublicProfile>> = null;
  let status = 200;
  try {
    profile = await withTimeout(resolvePublicProfile(username.toLowerCase()), {
      timeoutMs: 3000,
      context: 'profile share snapshot',
    });
    if (!profile) status = 404;
  } catch {
    status = 503;
  }

  let font: ArrayBuffer;
  try {
    font = await loadSatoshiFont();
  } catch {
    return new Response('Preview unavailable', {
      status: 503,
      headers: HEADERS,
    });
  }

  const fullName = profile
    ? sanitizeMetadataText(profile.displayName) ||
      sanitizeMetadataText(profile.username)
    : 'Profile unavailable';
  // Extreme display names use their exact public handle instead of clipping
  // words or shrinking below chat legibility. Page metadata keeps the full name.
  const publicHandle = sanitizeMetadataText(
    profile?.usernameNormalized || profile?.username
  );
  const name = fullName.length > 110 ? publicHandle : fullName;
  const image =
    profile?.avatarUrl && name.length <= 32
      ? await loadProfileShareImage(profile.avatarUrl)
      : null;

  return new ImageResponse(
    renderProfileShareCard({
      name,
      handle: publicHandle || undefined,
      image,
    }),
    {
      ...size,
      status,
      headers: HEADERS,
      fonts: [{ name: 'Satoshi', data: font, weight: 700, style: 'normal' }],
    }
  );
}

import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { isPublicationPending } from '@/lib/claim/claim-verification';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { isReadablePublicProfile } from '@/lib/synthetic/private-launch-fixture';
import { publicReleaseBlocker } from './public-release-eligibility.shared';

export interface VisitorBlocker {
  readonly message: string;
  readonly href: string;
}

type Profile = { id: string; settings?: unknown } & (
  | { handle: string; published: boolean }
  | { usernameNormalized: string | null; isPublic: unknown }
);

export function profileVisitorBlocker(
  profile: Profile | null | undefined
): VisitorBlocker | null {
  const handle =
    profile &&
    ('handle' in profile ? profile.handle : profile.usernameNormalized);
  if (
    profile &&
    handle &&
    isReadablePublicProfile(handle, {
      id: profile.id,
      isPublic: 'published' in profile ? profile.published : profile.isPublic,
    })
  )
    return null;
  return isPublicationPending(profile?.settings)
    ? { message: 'Profile private. Check your claim.', href: CLAIM_STATUS_HREF }
    : {
        message: 'Profile private. Contact support to publish.',
        href: APP_ROUTES.SUPPORT,
      };
}

export function visitorReleasePath(
  release: ReleaseViewModel | null | undefined
) {
  return release?.isPublicLink ? release.smartLinkPath : undefined;
}

export function releaseVisitorBlocker(
  profileBlocker: VisitorBlocker | null,
  release: ReleaseViewModel,
  eligible: boolean
): VisitorBlocker | null {
  if (profileBlocker) return profileBlocker;
  const reason = publicReleaseBlocker(
    {
      ...release,
      ...release.libraryState,
      releaseDate: release.releaseDate,
      artworkUrl: release.artworkUrl,

      hasProviderLinks: release.providers.some(provider =>
        Boolean(provider.url?.trim())
      ),
    },
    new Date(),
    { requireProviderLinks: true }
  );
  if (eligible && !reason) return null;
  return {
    message: 'Page private. ' + (reason ?? 'Check publication in Library.'),
    href: APP_ROUTES.LIBRARY,
  };
}

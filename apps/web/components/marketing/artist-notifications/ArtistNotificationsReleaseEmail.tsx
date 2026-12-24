import {
  DEMO_ARTIST_COVERS,
  DEMO_ARTIST_PUBLIC_RELEASES,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-artist';
import { buildFanNotificationPreview } from '@/lib/email/templates/release-day-notification';
import { ArtistNotificationsEmailFrame } from './ArtistNotificationsEmailFrame';

const { profile } = INTERNAL_DJ_DEMO_PERSONA;

/** The release email subscribers get, rendered by the template that sends it. */
export function ArtistNotificationsReleaseEmail() {
  const release =
    DEMO_ARTIST_PUBLIC_RELEASES.find(
      item => item.artworkUrl === DEMO_ARTIST_COVERS.nightFerry
    ) ?? DEMO_ARTIST_PUBLIC_RELEASES[0];
  if (!release) return null;

  const { html, subject } = buildFanNotificationPreview({
    artistName: profile.displayName,
    releaseTitle: release.title,
    artworkUrl: release.artworkUrl,
    username: profile.handle,
    slug: release.slug,
    streamingLinks: Object.entries(release.providerUrls).flatMap(
      ([providerId, url]) => (url ? [{ providerId, url }] : [])
    ),
  });

  return (
    <ArtistNotificationsEmailFrame
      html={html}
      label={`The email subscribers get: ${subject}. ${release.title} is out now.`}
    />
  );
}

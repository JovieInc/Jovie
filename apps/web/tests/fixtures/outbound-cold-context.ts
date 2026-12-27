import { getOutboundClaimUrl } from '@/lib/outbound/claim-url';
import type { ColdQueueDraftContext } from '@/lib/outbound/cold/queue-draft';

export function coldContext(): ColdQueueDraftContext {
  return {
    persona: {
      name: 'Catalog Artist',
      facts: [
        {
          text: 'Catalog Artist on Spotify',
          sourceUrl: 'https://open.spotify.com/artist/test',
        },
      ],
    },
    profileId: 'profile-1',
    recipientEmail: 'ada@example.com',
    fromName: 'Tim White',
    fromAddress: 'tim@outreach.example.com',
    artifact: {
      artistName: 'Catalog Artist',
      firstName: null,
      claimUrl: getOutboundClaimUrl('tok', { tracked: true }),
      artifact: 'profile',
      latestRelease: { title: 'Synthetic Release', releasedOn: '2026-10-01' },
      releaseCount: 3,
      platformCount: 2,
    },
    compliance: {
      mailingAddress: '123 Example St, Example City, CA 90012',
      unsubscribeUrl: 'https://outreach.example.com/u/synthetic',
      coldStream: { domain: 'outreach.example.com', onCoreDomain: false },
      suppressed: false,
      isFollowUp: false,
    },
  };
}

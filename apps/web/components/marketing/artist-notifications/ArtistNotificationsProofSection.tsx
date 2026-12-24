import type { ReactNode } from 'react';
import { ArtistProfileSectionHeader } from '@/components/marketing/artist-profile/ArtistProfileSectionHeader';
import { ArtistProfileSectionShell } from '@/components/marketing/artist-profile/ArtistProfileSectionShell';
import './ArtistNotificationsProofSection.css';

interface ArtistNotificationsProofSectionProps {
  readonly headline: string;
  readonly body: string;
  readonly sectionOccurrence: string;
  /** The one picture that proves the headline. */
  readonly children: ReactNode;
}

/** A headline, one sentence, and the product picture that proves it. */
export function ArtistNotificationsProofSection({
  headline,
  body,
  sectionOccurrence,
  children,
}: Readonly<ArtistNotificationsProofSectionProps>) {
  return (
    <ArtistProfileSectionShell
      sectionId='feature-split'
      sectionVariant='editorial'
      sectionOwner='apps/web/components/marketing/artist-notifications/ArtistNotificationsProofSection.tsx'
      sectionOccurrence={sectionOccurrence}
    >
      <ArtistProfileSectionHeader headline={headline} body={body} />
      <div className='an-proof__picture' data-accent='ion'>
        {children}
      </div>
    </ArtistProfileSectionShell>
  );
}

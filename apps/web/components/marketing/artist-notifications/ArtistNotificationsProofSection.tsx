import type { ReactNode } from 'react';
import { ArtistProfileSectionHeader } from '@/components/marketing/artist-profile/ArtistProfileSectionHeader';
import { ArtistProfileSectionShell } from '@/components/marketing/artist-profile/ArtistProfileSectionShell';
import './ArtistNotificationsProofSection.css';

interface ArtistNotificationsProofSectionProps {
  readonly headline: string;
  readonly body: string;
  readonly sectionOccurrence: string;
  /** Narrow pictures sit beside the text on computers, like the first screen. */
  readonly pictureBeside?: boolean;
  /** The one picture that proves the headline. */
  readonly children: ReactNode;
}

/** A headline, one sentence, and the product picture that proves it. */
export function ArtistNotificationsProofSection({
  headline,
  body,
  sectionOccurrence,
  pictureBeside = false,
  children,
}: Readonly<ArtistNotificationsProofSectionProps>) {
  return (
    <ArtistProfileSectionShell
      sectionId='feature-split'
      sectionVariant='editorial'
      sectionOwner='apps/web/components/marketing/artist-notifications/ArtistNotificationsProofSection.tsx'
      sectionOccurrence={sectionOccurrence}
      containerClassName={pictureBeside ? 'an-proof--beside' : undefined}
    >
      <ArtistProfileSectionHeader
        align='left'
        headline={headline}
        body={body}
      />
      <div className='an-proof__picture' data-accent='ion'>
        {children}
      </div>
    </ArtistProfileSectionShell>
  );
}

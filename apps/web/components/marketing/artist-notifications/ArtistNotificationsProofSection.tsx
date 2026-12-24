import type { ReactNode } from 'react';
import { ArtistProfileSectionHeader } from '@/components/marketing/artist-profile/ArtistProfileSectionHeader';
import { ArtistProfileSectionShell } from '@/components/marketing/artist-profile/ArtistProfileSectionShell';
import type { MarketingPenContractId } from '@/data/marketing/penContracts';
import './ArtistNotificationsProofSection.css';

interface ArtistNotificationsProofSectionProps {
  readonly headline: string;
  readonly body: string;
  readonly sectionId: 'capture' | 'feature-split';
  readonly sectionVariant: 'product-demo' | 'editorial';
  readonly sectionOccurrence: string;
  readonly penContractId?: MarketingPenContractId;
  /** The one picture that proves the headline. */
  readonly children: ReactNode;
}

/** A headline, one sentence, and the product picture that proves it. */
export function ArtistNotificationsProofSection({
  headline,
  body,
  sectionId,
  sectionVariant,
  sectionOccurrence,
  penContractId,
  children,
}: Readonly<ArtistNotificationsProofSectionProps>) {
  return (
    <ArtistProfileSectionShell
      sectionId={sectionId}
      sectionVariant={sectionVariant}
      sectionOwner='apps/web/components/marketing/artist-notifications/ArtistNotificationsProofSection.tsx'
      sectionOccurrence={sectionOccurrence}
      penContractId={penContractId}
    >
      <ArtistProfileSectionHeader headline={headline} body={body} />
      <div className='an-proof__picture' data-accent='ion'>
        {children}
      </div>
    </ArtistProfileSectionShell>
  );
}

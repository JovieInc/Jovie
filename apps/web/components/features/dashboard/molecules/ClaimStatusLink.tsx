import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ArtistProofStage } from '@/lib/claim/artist-proof';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';

type OpenStage = Exclude<ArtistProofStage, 'approved'>;

const STAGE_LABELS: Record<OpenStage, string> = {
  proof_needed: 'Confirm it’s you',
  more_proof_needed: 'We need more proof',
  being_checked: 'We’re checking your proof',
  not_confirmed: 'We couldn’t confirm it’s you',
};

/** Where the artist's claim stands, until it is approved. */
export function ClaimStatusLink({ stage }: Readonly<{ stage: OpenStage }>) {
  return (
    <Link
      href={CLAIM_STATUS_HREF}
      prefetch={false}
      data-testid='claim-status-link'
      className='focus-ring-themed mb-2 flex min-h-11 items-center justify-between gap-3 rounded-md border border-subtle px-3 py-2 text-app font-caption text-primary-token transition-colors duration-subtle hover:bg-surface-0'
    >
      {STAGE_LABELS[stage]}
      <ArrowRight
        className='size-4 shrink-0 text-tertiary-token'
        aria-hidden='true'
      />
    </Link>
  );
}

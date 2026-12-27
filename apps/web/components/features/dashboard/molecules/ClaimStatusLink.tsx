import { ChevronRight, ShieldCheck } from 'lucide-react';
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
      className='focus-ring-themed -mx-2 mb-2 flex min-h-11 items-center gap-2 rounded-(--app-shell-sidebar-floating-radius) p-2 text-app font-caption text-primary-token transition-colors duration-subtle hover:bg-interactive-hover focus-visible:bg-interactive-hover dark:hover:bg-on-media/6 dark:focus-visible:bg-on-media/6 motion-reduce:transition-none'
    >
      <span className='grid size-10 shrink-0 place-items-center text-tertiary-token'>
        <ShieldCheck aria-hidden='true' className='size-5' />
      </span>
      <span className='min-w-0 flex-1'>{STAGE_LABELS[stage]}</span>
      <ChevronRight
        className='size-4 shrink-0 text-tertiary-token rtl:rotate-180'
        aria-hidden='true'
      />
    </Link>
  );
}

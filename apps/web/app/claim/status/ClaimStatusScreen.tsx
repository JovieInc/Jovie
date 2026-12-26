import { Button } from '@jovie/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { SUPPORT_EMAIL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_REJECTION_REFUND_STATUS_MESSAGE } from '@/lib/billing/offer/claim-rejection';
import {
  activeProofCode,
  isProofReviewOnTime,
  PROOF_PLACE_LABELS,
} from '@/lib/claim/artist-proof';
import type { ArtistProof } from '@/lib/claim/artist-proof.server';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { CLAIM_STATUS_ERRORS, type ClaimStatusError } from './claim-status';
import { GetCodeForm } from './GetCodeForm';
import { ProofForm } from './ProofForm';

export interface ClaimStatusScreenProps {
  readonly waitingForSpotify?: boolean;
  readonly proof: ArtistProof | null;
  readonly now: Date;
  readonly error: ClaimStatusError | null;
  readonly getCodeAction: () => Promise<void>;
  readonly sendProofAction: (code: string, formData: FormData) => Promise<void>;
}

const REVIEW_PROMISE =
  'A person reviews your proof within 24 hours after you send it.';

function StatusPanel({
  title,
  body,
  children,
}: {
  readonly title: string;
  readonly body: string;
  readonly children: ReactNode;
}) {
  return (
    <section data-testid='claim-status'>
      <ContentSectionHeader
        headingLevel='h1'
        variant='plain'
        className='px-0 py-0'
        titleClassName='text-base'
        subtitleClassName='mt-1 text-sm leading-5'
        title={title}
        subtitle={body}
      />
      <div className='space-y-5 pt-5'>{children}</div>
    </section>
  );
}

function LinkButton({
  href,
  children,
  variant = 'secondary',
}: {
  readonly href: string;
  readonly children: ReactNode;
  readonly variant?: 'primary' | 'secondary';
}) {
  return (
    <Button asChild variant={variant} size='lg'>
      <Link href={href}>{children}</Link>
    </Button>
  );
}

/** The artist's own view of their claim. Nothing here decides it. */
export function ClaimStatusScreen(props: ClaimStatusScreenProps) {
  return (
    <div className='space-y-4'>
      {props.error ? (
        <p className='text-sm text-error' role='alert'>
          {CLAIM_STATUS_ERRORS[props.error]}
        </p>
      ) : null}
      <ClaimStatus {...props} />
    </div>
  );
}

function ClaimStatus({
  proof,
  waitingForSpotify,
  now,
  getCodeAction,
  sendProofAction,
}: ClaimStatusScreenProps) {
  if (!proof && waitingForSpotify) {
    return (
      <StatusPanel
        title='Waiting for Spotify'
        body='Your page stays private while we check your artist details again.'
      >
        <div className='flex flex-wrap items-center gap-3'>
          <Button asChild>
            <a href={CLAIM_STATUS_HREF}>Check Again</a>
          </Button>
          <Button asChild variant='ghost'>
            <Link href={APP_ROUTES.DASHBOARD}>Open Jovie</Link>
          </Button>
        </div>
      </StatusPanel>
    );
  }
  if (!proof) {
    return (
      <StatusPanel
        title='Nothing to confirm'
        body='You don’t have an artist claim waiting on you.'
      >
        <LinkButton href={APP_ROUTES.DASHBOARD}>Open Dashboard</LinkButton>
      </StatusPanel>
    );
  }
  const { record, handle, stage } = proof;
  switch (stage) {
    case 'being_checked':
      return (
        <StatusPanel
          title='We’re checking your proof'
          body={
            isProofReviewOnTime(record, now)
              ? 'A person checks it within 24 hours of when you sent it. Leave the text in place until we finish.'
              : 'This is taking longer than the 24 hours we promised. You don’t need to send anything else. Leave the text in place until we finish.'
          }
        >
          {record.proofPlace ? (
            <p className='text-pretty text-sm text-secondary-token'>
              You told us it’s in your {PROOF_PLACE_LABELS[record.proofPlace]}.
            </p>
          ) : null}
          <LinkButton href={APP_ROUTES.DASHBOARD}>Open Dashboard</LinkButton>
        </StatusPanel>
      );
    case 'approved':
      return (
        <StatusPanel
          title='We confirmed it’s you'
          body={
            record.proofSentAt
              ? 'You can take the text out of your bio now.'
              : 'Your claim to this artist profile is approved.'
          }
        >
          <LinkButton href={`/${encodeURIComponent(handle)}`} variant='primary'>
            See Your Artist Profile
          </LinkButton>
        </StatusPanel>
      );
    case 'not_confirmed':
      return (
        <StatusPanel
          title='We couldn’t confirm it’s you'
          body={`We turned down your claim to this artist profile.${
            CLAIM_REJECTION_REFUND_STATUS_MESSAGE[
              proof.refundStatus ?? 'failed'
            ]
          } If we got it wrong, email ${SUPPORT_EMAIL} and ask us to review it again.`}
        >
          <LinkButton
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Please review my artist claim again')}`}
          >
            Email Support
          </LinkButton>
        </StatusPanel>
      );
    case 'proof_needed':
    case 'more_proof_needed': {
      const active = activeProofCode(record, now);
      const more = stage === 'more_proof_needed';
      return (
        <StatusPanel
          title={more ? 'We need more proof' : 'Confirm it’s you'}
          body={
            active
              ? `${more ? 'We couldn’t tell it’s you from what you sent. Replace the old code with this one, then tell us where you put it.' : 'Add this text to one of the bios below, then tell us where it is.'} ${REVIEW_PROMISE}`
              : `Get a code and add it to a bio only your team can edit. ${REVIEW_PROMISE}`
          }
        >
          {active ? (
            <ProofForm
              handle={handle}
              {...active}
              sendProofAction={sendProofAction}
            />
          ) : (
            <GetCodeForm getCodeAction={getCodeAction} />
          )}
        </StatusPanel>
      );
    }
  }
}

import { Button, RadioGroup, RadioGroupItem } from '@jovie/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { StandaloneProductPage } from '@/components/organisms/StandaloneProductPage';
import { SUPPORT_EMAIL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import {
  activeProofCode,
  isProofReviewOnTime,
  PROOF_PLACE_LABELS,
  proofPasteText,
} from '@/lib/claim/artist-proof';
import type { ArtistProof } from '@/lib/claim/artist-proof.server';
import { PROOF_PLACES } from '@/lib/claim/claim-verification';
import { CopyProofText } from './CopyProofText';
import { CLAIM_STATUS_ERRORS, type ClaimStatusError } from './claim-status';

export interface ClaimStatusScreenProps {
  readonly proof: ArtistProof | null;
  readonly now: Date;
  readonly error: ClaimStatusError | null;
  readonly getCodeAction: () => Promise<void>;
  readonly sendProofAction: (formData: FormData) => Promise<void>;
}

const REVIEW_PROMISE =
  'A person reviews your proof within 24 hours after you send it.';

const DATE = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

function StatusCard({
  title,
  body,
  children,
}: {
  readonly title: string;
  readonly body: string;
  readonly children: ReactNode;
}) {
  return (
    <ContentSurfaceCard data-testid='claim-status'>
      <ContentSectionHeader
        headingLevel='h1'
        className='px-5 py-4 sm:px-6'
        title={title}
        subtitle={body}
      />
      <div className='space-y-5 p-5 sm:px-6'>{children}</div>
    </ContentSurfaceCard>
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

function ProofForm({
  handle,
  code,
  expiresAt,
  sendProofAction,
}: {
  readonly handle: string;
  readonly code: string;
  readonly expiresAt: Date;
  readonly sendProofAction: ClaimStatusScreenProps['sendProofAction'];
}) {
  return (
    <>
      <CopyProofText text={proofPasteText(handle, code)} />
      <form action={sendProofAction} className='space-y-4'>
        <input type='hidden' name='code' value={code} />
        <fieldset className='space-y-3'>
          <legend
            id='proof-place'
            className='mb-3 text-sm font-medium text-primary-token'
          >
            Where did you put it?
          </legend>
          <RadioGroup name='place' required aria-labelledby='proof-place'>
            {PROOF_PLACES.map(place => (
              <label
                key={place}
                htmlFor={`proof-${place}`}
                className='flex min-h-11 items-center gap-3 text-sm text-primary-token'
              >
                <RadioGroupItem id={`proof-${place}`} value={place} />
                {PROOF_PLACE_LABELS[place]}
              </label>
            ))}
          </RadioGroup>
        </fieldset>
        <p className='text-sm text-secondary-token'>
          Anywhere other than Spotify counts only if your Spotify artist page
          links to that account. If the text doesn&apos;t fit, end it right
          after the code. This code works until {DATE.format(expiresAt)}.
        </p>
        <Button type='submit' variant='primary' size='lg'>
          I Added The Text
        </Button>
      </form>
    </>
  );
}

/** The artist's own view of their claim. Nothing here decides it. */
export function ClaimStatusScreen(props: ClaimStatusScreenProps) {
  return (
    // h-svh makes the page its own scroll container, like /claim.
    <StandaloneProductPage width='sm' className='h-svh sm:pt-24'>
      <div className='space-y-4'>
        {props.error ? (
          <p className='text-sm text-error' role='alert'>
            {CLAIM_STATUS_ERRORS[props.error]}
          </p>
        ) : null}
        <ClaimStatus {...props} />
      </div>
    </StandaloneProductPage>
  );
}

function ClaimStatus({
  proof,
  now,
  getCodeAction,
  sendProofAction,
}: ClaimStatusScreenProps) {
  if (!proof) {
    return (
      <StatusCard
        title='Nothing to confirm'
        body="You don't have an artist claim waiting on you."
      >
        <LinkButton href={APP_ROUTES.DASHBOARD}>Open Dashboard</LinkButton>
      </StatusCard>
    );
  }
  const { record, handle, stage } = proof;
  switch (stage) {
    case 'being_checked':
      return (
        <StatusCard
          title="We're checking your proof"
          body={
            isProofReviewOnTime(record, now)
              ? 'A person checks it within 24 hours of when you sent it. Leave the text in place until we finish.'
              : "This is taking longer than the 24 hours we promised. You don't need to send anything else. Leave the text in place until we finish."
          }
        >
          {record.proofPlace ? (
            <p className='text-sm text-secondary-token'>
              You told us it&apos;s in your{' '}
              {PROOF_PLACE_LABELS[record.proofPlace]}.
            </p>
          ) : null}
          <LinkButton href={APP_ROUTES.DASHBOARD}>Open Dashboard</LinkButton>
        </StatusCard>
      );
    case 'approved':
      return (
        <StatusCard
          title="We confirmed it's you"
          body={
            record.proofSentAt
              ? 'You can take the text out of your bio now.'
              : 'Your claim to this artist profile is approved.'
          }
        >
          <LinkButton href={`/${encodeURIComponent(handle)}`} variant='primary'>
            See Your Artist Profile
          </LinkButton>
        </StatusCard>
      );
    case 'not_confirmed':
      return (
        <StatusCard
          title="We couldn't confirm it's you"
          body={`We turned down your claim to this artist profile.${
            record.refundId
              ? ' We canceled your subscription and refunded your first month.'
              : ''
          } If we got it wrong, email ${SUPPORT_EMAIL} and ask us to review it again.`}
        >
          <LinkButton
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Please review my artist claim again')}`}
          >
            Email Support
          </LinkButton>
        </StatusCard>
      );
    case 'proof_needed':
    case 'more_proof_needed': {
      const active = activeProofCode(record, now);
      const more = stage === 'more_proof_needed';
      return (
        <StatusCard
          title={more ? 'We need more proof' : "Confirm it's you"}
          body={
            active
              ? `${more ? "We couldn't tell it's you from what you sent. Replace the old code with this one, then tell us where you put it." : 'Add this text to one of the bios below, then tell us where it is.'} ${REVIEW_PROMISE}`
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
            <form action={getCodeAction}>
              <Button type='submit' variant='primary' size='lg'>
                Get Code
              </Button>
            </form>
          )}
        </StatusCard>
      );
    }
  }
}

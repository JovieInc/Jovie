'use client';

import { Button } from '@jovie/ui';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { PropsWithChildren, ReactNode } from 'react';
import {
  confirmationFrame,
  PaidReceipt,
} from '@/components/organisms/billing/UpgradeConfirmation';
import { UpgradeScreen } from '@/components/organisms/billing/UpgradeScreen';
import { SUPPORT_EMAIL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_REJECTION_REFUND_STATUS_MESSAGE } from '@/lib/billing/offer/claim-rejection';
import { paidScreen, sidebarCard } from '@/lib/billing/offer/paid';
import { PROOF_PLACE_LABELS, proofPasteText } from '@/lib/claim/artist-proof';
import {
  CLAIM_STATUS_HREF,
  CLAIM_STEPS_HREF,
} from '@/lib/claim/claim-status-href';
import { ClaimHeading, useReviewTime } from '@/lib/claim/ReviewTime';
import { CopyProofText } from './CopyProofText';
import {
  CLAIM_STATUS_ERRORS,
  type ClaimStatusError,
  type claimView,
} from './claim-status';
import { GetCodeForm } from './GetCodeForm';
import { ProofForm } from './ProofForm';

const RequestBadge = dynamic(() =>
  import('@/app/billing/success/CheckoutSuccessClient').then(
    m => m.RequestBadge
  )
);

export interface ClaimStatusScreenProps {
  readonly paidCheckout?: boolean;
  readonly preview?: ReactNode;
  readonly canRequestBadge?: boolean;
  readonly isPublic?: boolean;
  readonly waitingForSpotify?: boolean;
  /** The artist came back to the steps after telling us where the code is. */
  readonly backToSteps?: boolean;
  readonly proof: ReturnType<typeof claimView> | null;
  readonly now: Date;
  readonly error: ClaimStatusError | null;
  readonly getCodeAction: () => Promise<void>;
  readonly sendProofAction: (code: string, formData: FormData) => Promise<void>;
}

function Progress({ confirmed }: { readonly confirmed: boolean }) {
  return (
    <ol
      aria-label='Claim Progress'
      className='mt-6 grid grid-cols-3 gap-2 text-start text-xs sm:mt-10'
    >
      {paidScreen.progress.map((label, index) => (
        <li
          key={label}
          aria-current={!confirmed && index === 1 ? 'step' : undefined}
          className={!confirmed && index === 2 ? 'text-secondary-token' : ''}
        >
          <div aria-hidden className='mb-2 h-0.5 rounded-full bg-on-media/15'>
            <div
              className={
                confirmed || !index
                  ? 'h-full bg-current'
                  : index === 1
                    ? 'h-full w-5/12 bg-(--color-accent-blue)'
                    : 'hidden'
              }
            />
          </div>
          {label}
        </li>
      ))}
    </ol>
  );
}

function Action({ href, children }: PropsWithChildren<{ href: string }>) {
  return (
    <Button asChild variant='primary'>
      <Link href={href}>{children}</Link>
    </Button>
  );
}

export function ClaimStatusScreen({
  proof,
  now,
  error,
  waitingForSpotify,
  paidCheckout,
  preview,
  canRequestBadge,
  isPublic,
  backToSteps,
  getCodeAction,
  sendProofAction,
}: ClaimStatusScreenProps) {
  const stage = proof?.stage;
  const more = stage === 'more_proof_needed';
  const reopened = backToSteps ? proof?.reopen : null;
  const editing = more || stage === 'proof_needed' || Boolean(reopened);
  const paid = paidCheckout || proof?.paid;
  const active = proof?.active ?? reopened;
  const confirmed = proof?.stage === 'approved' && isPublic === true;
  const checking = stage === 'being_checked' && !reopened;
  const time = useReviewTime(proof?.proofSentAt, now);
  const place = proof?.proofPlace
    ? PROOF_PLACE_LABELS[proof.proofPlace]
    : 'bio';
  const rejected = proof?.stage === 'not_confirmed';
  const showPreview = preview && (confirmed || checking);
  return (
    <UpgradeScreen
      {...confirmationFrame(editing || confirmed || rejected)}
      preview={
        showPreview ? (
          <>
            <p className='mb-3 text-center text-xs text-secondary-token'>
              {confirmed ? 'Anyone can open it' : 'Private for now'}
            </p>
            {preview}
          </>
        ) : null
      }
    >
      <section
        data-testid='claim-status'
        className='w-full max-w-lg pt-2 md:pt-3'
      >
        {error && (
          <p className='mb-3 text-sm text-error' role='alert'>
            {CLAIM_STATUS_ERRORS[error]}
          </p>
        )}
        {!proof &&
          (waitingForSpotify ? (
            <ClaimHeading
              title='Waiting for Spotify'
              body='Your page stays private while we check your artist details again.'
            />
          ) : (
            <ClaimHeading
              title='Nothing to confirm'
              body='You don’t have an artist claim waiting on you.'
            />
          ))}
        {editing && (
          <ClaimHeading
            title={
              more
                ? paidScreen.more
                : paidCheckout
                  ? paidScreen.title
                  : 'Confirm it’s you'
            }
            body={
              more
                ? proof?.reason || paidScreen.replace
                : paidCheckout
                  ? paidScreen.private
                  : 'Your page goes public once we confirm it’s you.'
            }
          />
        )}
        {checking && (
          <ClaimHeading
            title={time ? sidebarCard.checking : paidScreen.late}
            body={
              time
                ? paidScreen.checking + ' ' + paidScreen.deadline(place, time)
                : paidScreen.lateDetail
            }
          />
        )}
        {stage === 'approved' && (
          <ClaimHeading
            title={confirmed ? paidScreen.approved : 'We confirmed it’s you.'}
            body={
              proof?.proofSentAt
                ? paidScreen.remove
                : 'Your claim to this artist profile is approved.'
            }
          />
        )}
        {rejected && (
          <ClaimHeading
            title={sidebarCard.pageFailed}
            body={`We turned down your claim to this artist profile.${CLAIM_REJECTION_REFUND_STATUS_MESSAGE[paid ? (proof.refundStatus ?? 'failed') : 'failed']}`}
          />
        )}
        {paid && (editing || checking || confirmed) && (
          <Progress confirmed={confirmed} />
        )}
        {editing && proof ? (
          <div className='mt-5 sm:mt-6'>
            {active ? (
              <ProofForm
                handle={proof.handle}
                {...active}
                place={proof.proofPlace}
                sendProofAction={sendProofAction}
              />
            ) : (
              <GetCodeForm getCodeAction={getCodeAction} />
            )}
            {reopened && (
              <Button asChild variant='ghost' className='mt-3'>
                <Link href={CLAIM_STATUS_HREF}>{paidScreen.keep}</Link>
              </Button>
            )}
            <p className='mt-3 flex items-center justify-between gap-3 text-start text-xs text-secondary-token'>
              {paidScreen.noBio}
              <a
                className='inline-flex min-h-11 items-center underline'
                href={`mailto:${SUPPORT_EMAIL}?subject=Please%20confirm%20my%20artist%20claim%20another%20way`}
              >
                {paidScreen.support}
              </a>
            </p>
          </div>
        ) : (
          <>
            {checking && proof?.sentCode && (
              <div className='mt-6 text-start'>
                <CopyProofText
                  text={proofPasteText(
                    proof.handle,
                    proof.sentCode,
                    proof.proofPlace ?? 'spotify_bio'
                  )}
                />
              </div>
            )}
            <div className='mt-8 flex flex-wrap items-center justify-center gap-3'>
              {waitingForSpotify && (
                <Action href={CLAIM_STATUS_HREF}>Check Again</Action>
              )}
              {rejected ? (
                <Action
                  href={`mailto:${SUPPORT_EMAIL}?subject=Please%20review%20my%20artist%20claim%20again`}
                >
                  {paidScreen.support}
                </Action>
              ) : confirmed ? (
                <>
                  <Action href={`/${encodeURIComponent(proof.handle)}`}>
                    {paidScreen.see}
                  </Action>
                  {canRequestBadge && <RequestBadge />}
                </>
              ) : (
                <Action href={APP_ROUTES.DASHBOARD}>{paidScreen.open}</Action>
              )}
              {checking && proof?.reopen && (
                <Button asChild variant='ghost'>
                  <Link href={CLAIM_STEPS_HREF}>{paidScreen.back}</Link>
                </Button>
              )}
            </div>
          </>
        )}
        {paidCheckout && <PaidReceipt />}
      </section>
    </UpgradeScreen>
  );
}

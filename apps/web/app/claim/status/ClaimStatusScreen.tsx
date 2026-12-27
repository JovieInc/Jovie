'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  confirmationFrame,
  PaidReceipt,
  RequestBadge,
} from '@/components/organisms/billing/UpgradeConfirmation';
import { UpgradeScreen } from '@/components/organisms/billing/UpgradeScreen';
import { SUPPORT_EMAIL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import {
  CLAIM_PENDING_REFUND_LINE,
  CLAIM_REJECTION_REFUND_STATUS_MESSAGE,
} from '@/lib/billing/offer/claim-rejection';
import { PROOF_PLACE_LABELS } from '@/lib/claim/artist-proof';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { ClaimHeading, ReviewHeading } from '@/lib/claim/ReviewTime';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import {
  CLAIM_STATUS_ERRORS,
  type ClaimStatusError,
  type claimView,
} from './claim-status';
import { GetCodeForm } from './GetCodeForm';
import { ProofForm } from './ProofForm';

export interface ClaimStatusScreenProps {
  readonly paidCheckout?: boolean;
  readonly preview?: ReactNode;
  readonly canRequestBadge?: boolean;
  readonly isPublic?: boolean;
  readonly waitingForSpotify?: boolean;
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
      {['Paid', 'Confirm it’s you', 'Page goes public'].map((label, index) => (
        <li
          key={label}
          aria-current={!confirmed && index === 1 ? 'step' : undefined}
          className={!confirmed && index === 2 ? 'text-secondary-token' : ''}
        >
          <div aria-hidden className='mb-2 h-0.5 rounded-full bg-on-media/15'>
            <div
              className={
                confirmed || index === 0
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

function Action({
  href,
  children,
}: {
  readonly href: string;
  readonly children: ReactNode;
}) {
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
  getCodeAction,
  sendProofAction,
}: ClaimStatusScreenProps) {
  const stage = proof?.stage;
  const more = stage === 'more_proof_needed';
  const editing = more || stage === 'proof_needed';
  const paid = paidCheckout || proof?.paid;
  const active = proof?.active;
  const confirmed = proof?.stage === 'approved' && isPublic === true;
  const checking = stage === 'being_checked';
  const rejected = proof?.stage === 'not_confirmed';
  const showPreview = preview && (confirmed || checking);
  return (
    <UpgradeScreen
      {...confirmationFrame(editing || confirmed)}
      preview={
        showPreview ? (
          <>
            <p className='mb-3 text-center text-(length:--linear-caption-size) text-secondary-token'>
              {confirmed ? 'Anyone can open it' : 'Private for now'}
            </p>
            {preview}
          </>
        ) : null
      }
    >
      <section
        data-testid='claim-status'
        className='w-full max-w-130 pt-2 md:pt-3'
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
                ? 'We couldn’t find it.'
                : paidCheckout
                  ? `You’re on ${PRO_PLAN_DISPLAY_NAME}.`
                  : 'Confirm it’s you'
            }
            body={
              more
                ? proof?.reason ||
                  'Replace the old code with this one, then tell us where you put it.'
                : paidCheckout
                  ? 'Confirm it’s you, and your page goes public.'
                  : 'Your page goes public once we confirm it’s you.'
            }
          />
        )}
        {checking && proof?.proofSentAt && (
          <ReviewHeading
            sentAt={proof.proofSentAt}
            initial={now}
            place={
              proof.proofPlace ? PROOF_PLACE_LABELS[proof.proofPlace] : 'bio'
            }
          />
        )}
        {stage === 'approved' && (
          <ClaimHeading
            title={
              confirmed ? 'Your page is public.' : 'We confirmed it’s you.'
            }
            body={
              proof?.proofSentAt
                ? 'You can take the line out of your bio.'
                : 'Your claim to this artist profile is approved.'
            }
          />
        )}
        {rejected && (
          <ClaimHeading
            title='We couldn’t confirm it’s you.'
            body={`We turned down your claim to this artist profile.${CLAIM_REJECTION_REFUND_STATUS_MESSAGE[proof.refundStatus ?? 'failed']}`}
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
                sendProofAction={sendProofAction}
              />
            ) : (
              <GetCodeForm getCodeAction={getCodeAction} />
            )}
            <p className='mt-4 px-1 text-start text-(length:--linear-caption-size) leading-5 text-secondary-token'>
              A person checks within 24 hours. Leave the line up until then.
              {paid ? CLAIM_PENDING_REFUND_LINE : ''}
            </p>
          </div>
        ) : (
          <div className='mt-8 flex flex-wrap items-center justify-center gap-3'>
            {waitingForSpotify && (
              <Action href={CLAIM_STATUS_HREF}>Check Again</Action>
            )}
            {rejected ? (
              <Action
                href={`mailto:${SUPPORT_EMAIL}?subject=Please%20review%20my%20artist%20claim%20again`}
              >
                Email Support
              </Action>
            ) : confirmed ? (
              <>
                <Action href={`/${encodeURIComponent(proof.handle)}`}>
                  See Your Page
                </Action>
                {canRequestBadge && <RequestBadge />}
              </>
            ) : (
              <Action href={APP_ROUTES.DASHBOARD}>Open Jovie</Action>
            )}
          </div>
        )}
        {paidCheckout && <PaidReceipt />}
      </section>
    </UpgradeScreen>
  );
}

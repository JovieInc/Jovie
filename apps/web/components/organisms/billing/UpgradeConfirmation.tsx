import { Button, Spinner } from '@jovie/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { Wordmark } from '@/lib/brand/primitives';
import { UpgradeScreen } from './UpgradeScreen';

export interface UpgradeConfirmationAction {
  readonly label: string;
  readonly href: string;
}

export interface UpgradeConfirmationProps {
  /** pending: still confirming; recovery: not confirmed; success: paid. */
  readonly kind: 'pending' | 'recovery' | 'success';
  readonly title: string;
  readonly subtitle: string;
  /** Success: the most useful next step, and a quiet second one. */
  readonly primary?: UpgradeConfirmationAction | null;
  readonly secondary?: UpgradeConfirmationAction | null;
  /** Success: what the payment record says, by the Billing link. */
  readonly status?: string | null;
  /** Recovery: resume the still-open checkout. */
  readonly openCheckoutUrl?: string | null;
  /** Recovery: read the checkout session again. */
  readonly onCheckAgain?: (() => void) | null;
  /** Success: request the reviewed verified badge. */
  readonly verification?: {
    readonly label: string;
    readonly disabled: boolean;
    readonly onRequest: () => void;
  } | null;
  readonly badge?: ReactNode;
  readonly feedback?: string | null;
  /** The buyer's own page. Not drawn while recovering. */
  readonly preview?: ReactNode;
}

export function confirmationFrame(showExit: boolean) {
  return {
    className:
      'h-svh overflow-y-auto bg-[radial-gradient(ellipse_55%_42%_at_50%_25%,color-mix(in_oklab,var(--color-accent-blue)_13%,transparent),transparent)] px-4 pt-0 sm:pt-0 [&>header]:h-14 [&>header]:shrink-0 [&>header]:max-w-none [&>header>span]:hidden [&>header>div]:w-full [&>header>div]:justify-between [&>div:first-of-type]:mt-3.5 sm:[&>div:first-of-type]:mt-11 [&>div:first-of-type]:max-w-[520px]',
    back: (
      <>
        <Wordmark height={24} color='currentColor' title='Jovie' />
        {showExit && (
          <Link
            href={APP_ROUTES.DASHBOARD}
            className='inline-flex min-h-11 items-center text-[13px] text-secondary-token'
          >
            Open Jovie
          </Link>
        )}
      </>
    ),
  };
}

const TEST_IDS = {
  pending: 'checkout-success-pending',
  recovery: 'checkout-success-recovery',
  success: 'checkout-success-paid',
} as const;

const SECONDARY_LINK_CLASS =
  'relative inline-flex min-h-7 items-center rounded-full px-3 text-xs font-medium text-secondary-token transition-colors hover:text-primary-token focus-ring-themed before:absolute before:left-1/2 before:top-1/2 before:h-full before:min-h-11 before:min-w-11 before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-empty';

/**
 * The screen after paying (JOV-17982): one title, one line, the next step,
 * and the buyer's own page below. Pending and paid share one geometry, so the
 * swap grows the block downward without moving anything already drawn.
 */
export function UpgradeConfirmation({
  kind,
  title,
  subtitle,
  primary = null,
  secondary = null,
  status = null,
  openCheckoutUrl = null,
  onCheckAgain = null,
  verification = null,
  badge,
  feedback = null,
  preview = null,
}: UpgradeConfirmationProps) {
  return (
    <UpgradeScreen
      {...confirmationFrame(
        kind === 'success' &&
          primary?.href !== APP_ROUTES.DASHBOARD &&
          secondary?.href !== APP_ROUTES.DASHBOARD
      )}
      preview={kind === 'recovery' ? null : preview}
    >
      <div
        className='flex w-full flex-col items-center'
        data-testid={TEST_IDS[kind]}
      >
        <h1 className='text-balance text-[29px] leading-[33px] font-medium tracking-tight text-primary-token sm:text-[46px] sm:leading-[52px]'>
          {title}
        </h1>
        <p
          className='mt-2 text-sm leading-6 text-secondary-token'
          aria-live={kind === 'pending' ? 'polite' : undefined}
        >
          {subtitle}
        </p>

        {kind === 'pending' ? (
          <div className='mt-6 flex min-h-9 items-center' aria-busy='true'>
            <Spinner size='sm' label={title} />
          </div>
        ) : null}

        {kind === 'recovery' && primary ? (
          <div className='mt-6 flex flex-wrap items-center justify-center gap-3'>
            <PrimaryAction href={primary.href} label={primary.label} />
            {onCheckAgain ? (
              <Button
                type='button'
                variant='tertiary'
                size='lg'
                data-testid='checkout-check-again'
                onClick={onCheckAgain}
              >
                Check Again
              </Button>
            ) : null}
          </div>
        ) : null}
        {kind === 'recovery' && !primary ? (
          <div className='mt-6 flex flex-wrap items-center justify-center gap-3'>
            {openCheckoutUrl ? (
              <PrimaryAction
                href={openCheckoutUrl}
                testId='checkout-resume-open-session'
                label='Try Again'
              />
            ) : null}
            {!openCheckoutUrl ? (
              <PrimaryAction
                href={onCheckAgain ? undefined : APP_ROUTES.BILLING}
                onClick={onCheckAgain ?? undefined}
                testId='checkout-check-again'
                label='Check Again'
              />
            ) : null}
            <Link
              href={secondary?.href ?? APP_ROUTES.SUPPORT}
              className={SECONDARY_LINK_CLASS}
            >
              {secondary?.label ?? 'Contact Support'}
            </Link>
          </div>
        ) : null}

        {kind === 'success' ? (
          <>
            {primary ? (
              <div className='mt-6 flex flex-wrap items-center justify-center gap-3'>
                <PrimaryAction href={primary.href} label={primary.label} />
                {badge}
                {secondary ? (
                  <Link
                    href={secondary.href}
                    prefetch={false}
                    className={SECONDARY_LINK_CLASS}
                  >
                    {secondary.label}
                  </Link>
                ) : null}
              </div>
            ) : null}
            {status ? (
              <p
                className='mt-4 text-xs text-tertiary-token'
                data-testid='checkout-success-status'
              >
                {status}{' '}
                <Link
                  href={APP_ROUTES.BILLING}
                  className='underline underline-offset-2 hover:text-secondary-token'
                >
                  Billing
                </Link>
              </p>
            ) : null}
            {verification ? (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='mt-2'
                onClick={verification.onRequest}
                disabled={verification.disabled}
              >
                {verification.label}
              </Button>
            ) : null}
            {feedback ? (
              <output
                className='mt-2 text-xs text-secondary-token'
                aria-live='polite'
                aria-atomic='true'
              >
                {feedback}
              </output>
            ) : null}
          </>
        ) : null}
      </div>
    </UpgradeScreen>
  );
}

interface PrimaryActionProps {
  readonly label: string;
  readonly href?: string;
  readonly onClick?: () => void;
  readonly testId?: string;
}

/** The screen's one primary action; every state renders at most one. */
function PrimaryAction({ label, href, onClick, testId }: PrimaryActionProps) {
  return (
    <Button
      asChild={href !== undefined}
      type={href === undefined ? 'button' : undefined}
      variant='primary'
      size='sm'
      onClick={href === undefined ? onClick : undefined}
      data-testid={href === undefined ? testId : undefined}
    >
      {href === undefined ? (
        label
      ) : /^https?:\/\//.test(href) ? (
        <a href={href} data-testid={testId}>
          {label}
        </a>
      ) : (
        <Link href={href} data-testid={testId}>
          {label}
        </Link>
      )}
    </Button>
  );
}

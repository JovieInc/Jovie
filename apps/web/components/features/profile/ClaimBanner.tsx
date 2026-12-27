// @coverage-via apps/web/tests/components/profile/ClaimBanner.test.tsx
'use client';

import { ArrowRight, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { ClaimBannerVariant } from '@/app/[username]/_lib/claim-banner-state';
import {
  PUBLIC_PROFILE_DESKTOP_CONTEXT,
  PUBLIC_PROFILE_DESKTOP_EVENTS,
  readPublicProfileLayout,
} from '@/data/publicProfileDesktopOptimization';
import { track } from '@/lib/analytics';

export interface ClaimBannerProps {
  readonly profileHandle: string;
  readonly displayName?: string;
  readonly ctaHref?: string;
  readonly ctaLabel?: string;
  readonly prefetch?: boolean;
  readonly variant?: ClaimBannerVariant;
  /**
   * A variant this banner may switch to once the visitor's URL is known.
   * Its copy is laid out invisibly in the same cell so the banner keeps one
   * height whichever copy shows.
   */
  readonly reserveVariant?: ClaimBannerVariant;
  /**
   * False while the variant is still the server's guess, so the impression is
   * counted once, for the copy the visitor actually reads.
   */
  readonly trackExposure?: boolean;
}

const COPY: Record<
  ClaimBannerVariant,
  { body: string; ctaLabel: string | null }
> = {
  organic: {
    body: 'This profile is unclaimed. Is it yours? Claim it with Spotify.',
    ctaLabel: 'Claim Profile',
  },
  claim_intent: {
    body: 'Your profile is ready. Claim it to start editing.',
    ctaLabel: 'Claim Profile',
  },
  direct_in_progress: {
    body: 'Finish claiming this profile to connect Spotify and go live.',
    ctaLabel: 'Continue Claim',
  },
  verified_claim: {
    body: 'This profile is unclaimed. Verify ownership with the matching Spotify artist to claim it.',
    ctaLabel: 'Verify & Claim',
  },
  unsupported: {
    body: 'This profile is unclaimed. Verified ownership is required before it can be claimed.',
    ctaLabel: null,
  },
};

export function ClaimBanner({
  profileHandle,
  displayName,
  ctaHref,
  ctaLabel,
  prefetch,
  variant = 'organic',
  reserveVariant,
  trackExposure = true,
}: ClaimBannerProps) {
  const trackedImpressionKeys = useRef<Set<string>>(new Set());
  const copy = COPY[variant];
  const reservedBody =
    reserveVariant && reserveVariant !== variant
      ? COPY[reserveVariant].body
      : null;
  const resolvedCtaLabel = ctaLabel ?? copy.ctaLabel;
  const trackedDestination = ctaHref?.startsWith('/claim/')
    ? '/claim/[token]'
    : ctaHref;

  useEffect(() => {
    if (!trackExposure) return;
    const impressionKey = `${profileHandle}:${variant}`;
    if (trackedImpressionKeys.current.has(impressionKey)) return;
    trackedImpressionKeys.current.add(impressionKey);

    track(PUBLIC_PROFILE_DESKTOP_EVENTS.EXPOSURE, {
      profile_handle: profileHandle,
      variant,
      layout: readPublicProfileLayout(),
      ...PUBLIC_PROFILE_DESKTOP_CONTEXT,
    });
  }, [profileHandle, trackExposure, variant]);

  const name = displayName || profileHandle;

  return (
    <header
      className='relative w-full overflow-hidden bg-base text-primary-token border-b border-subtle'
      data-testid='claim-banner'
    >
      <div className='absolute inset-0 bg-surface-1 opacity-60' aria-hidden />
      <div className='relative max-w-4xl mx-auto px-4 py-2 sm:py-3'>
        <div className='flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-3'>
          {/* Banner text */}
          <div className='flex min-w-0 items-center gap-2 text-center sm:max-w-sm sm:text-start'>
            <Sparkles
              className='h-4 w-4 shrink-0 max-sm:hidden'
              aria-hidden='true'
            />
            <p className='grid text-xs sm:text-sm font-semibold leading-tight tracking-tight'>
              {/* Keep each message in its own grid cell across hydration.
                  Only visibility changes when the claim intent becomes known. */}
              <span
                key={variant}
                className='col-start-1 row-start-1'
                data-testid='claim-banner-copy'
              >
                {copy.body}
              </span>
              {reservedBody ? (
                <span
                  key={reserveVariant}
                  className='invisible col-start-1 row-start-1'
                  aria-hidden='true'
                  data-testid='claim-banner-reserved-copy'
                >
                  {reservedBody}
                </span>
              ) : null}
            </p>
          </div>

          <form action='/claim/why' method='get'>
            <input type='hidden' name='profile' value={profileHandle} />
            <button
              type='submit'
              className='text-xs text-secondary-token underline underline-offset-4 focus-ring-themed'
            >
              Why does this page exist?
            </button>
          </form>
          {ctaHref && resolvedCtaLabel ? (
            <Link
              href={ctaHref}
              prefetch={prefetch}
              className='inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-btn-primary px-3.5 py-1.5 text-xs font-semibold text-btn-primary-foreground shadow-sm ring-1 ring-subtle transition-opacity hover:opacity-95 focus-ring-transparent-offset sm:text-sm'
              data-testid='claim-banner-cta'
              aria-label={`${resolvedCtaLabel} for ${name}`}
              onClick={() => {
                track(PUBLIC_PROFILE_DESKTOP_EVENTS.OUTCOME, {
                  profile_handle: profileHandle,
                  destination: trackedDestination,
                  variant,
                  layout: readPublicProfileLayout(),
                  ...PUBLIC_PROFILE_DESKTOP_CONTEXT,
                });
              }}
            >
              <span
                className='whitespace-nowrap'
                data-testid='claim-banner-cta-label'
              >
                {resolvedCtaLabel}
              </span>
              <ArrowRight
                className='h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4'
                aria-hidden='true'
              />
            </Link>
          ) : null}
        </div>
      </div>
    </header>
  );
}

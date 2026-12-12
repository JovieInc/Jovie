'use client';

import { useEffect } from 'react';
import { AuthenticatedAuthEntryGuard } from '@/components/features/auth/AuthenticatedAuthEntryGuard';
import { AuthLayout } from '@/components/features/auth/AuthLayout';
import '@/components/homepage/v3/form.css';
import { APP_ROUTES } from '@/constants/routes';
import {
  WAITLIST_FRONT_DOOR_CONTEXT,
  WAITLIST_FRONT_DOOR_EVENTS,
} from '@/data/homepageFrontDoorCta';
import { AuthRoutePrefetch, AuthShell } from '@/features/auth';
import { page, track } from '@/lib/analytics';
import { cn } from '@/lib/utils';
import { WaitlistRoleForm } from './WaitlistRoleForm';

/**
 * Unauthenticated /waitlist handoff (JOV-5334 / JOV-5376).
 *
 * Shared auth shell: chrome-20 mark, Continue to Jovie, email + providers.
 * Get started on marketing pages lands here instead of unfinished /start chat.
 * Auth completion continues into /start.
 *
 * With public signup closed (`PUBLIC_SIGNUP_CLOSED`, canon/PRODUCT.md
 * 2026-11-02) the same shell shows the role-qualifying waitlist form instead
 * of sign-up; returning users still reach sign-in.
 */
export function WaitlistPublicLanding({
  signupClosed = false,
}: Readonly<{ signupClosed?: boolean }> = {}) {
  useEffect(() => {
    page('waitlist', WAITLIST_FRONT_DOOR_CONTEXT);
    track(WAITLIST_FRONT_DOOR_EVENTS.PAGE_VIEW, WAITLIST_FRONT_DOOR_CONTEXT);
    track(WAITLIST_FRONT_DOOR_EVENTS.CTA_EXPOSED, WAITLIST_FRONT_DOOR_CONTEXT);
  }, []);

  const layoutVariant = signupClosed ? 'split' : 'stack';
  const chrome = signupClosed ? 'default' : 'splash-b';

  return (
    <AuthenticatedAuthEntryGuard>
      <AuthLayout
        formTitle={signupClosed ? 'Join the waitlist' : 'Continue to Jovie'}
        chrome={chrome}
        showFormTitle={signupClosed}
        showFooterPrompt={false}
        footerPrompt='Already have an account?'
        footerLinkText='Log in'
        footerLinkHref={APP_ROUTES.SIGNIN}
        layoutVariant={layoutVariant}
      >
        <AuthRoutePrefetch href={APP_ROUTES.SIGNIN} />
        <div
          data-testid='waitlist-public-landing'
          className={cn('flex w-full flex-col', signupClosed && 'text-left')}
        >
          {signupClosed ? (
            <>
              <AuthShell
                mode='sign-in'
                oauthOnly
                suppressOneTap
                fallbackRedirectUrl={APP_ROUTES.DASHBOARD}
              />
              <p className='my-5 text-2xs font-medium text-tertiary-token'>
                Or join the waitlist
              </p>
              <div className='waitlist-auth-form w-full'>
                <WaitlistRoleForm
                  qualify
                  presentation='chips'
                  align='start'
                  title='Join the waitlist'
                  headingLevel={2}
                />
              </div>
            </>
          ) : (
            <AuthShell
              mode='sign-up'
              forceOppositeModeHardNavigation
              oppositeModeUrl={APP_ROUTES.SIGNIN}
              fallbackRedirectUrl={APP_ROUTES.START}
              suppressOneTap
              marketingCapture
            />
          )}
        </div>
      </AuthLayout>
    </AuthenticatedAuthEntryGuard>
  );
}

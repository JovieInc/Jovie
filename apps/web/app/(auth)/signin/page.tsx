import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { AuthFormSkeleton } from '@/components/molecules/LoadingSkeleton';
import { APP_ROUTES } from '@/constants/routes';
import { getAuthenticatedAuthEntryRedirectFromParams } from '@/lib/auth/access-route-redirect';
import { CanonicalUserState, resolveUserState } from '@/lib/auth/gate';
import { documentTitle } from '@/lib/seo/document-title';
import { SignInPageClient } from './SignInPageClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: documentTitle('Log in to Jovie'),
};

export default async function SignInPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const params = await searchParams;
  const authResult = await resolveUserState({ createDbUserIfMissing: false });

  if (authResult.state !== CanonicalUserState.UNAUTHENTICATED) {
    redirect(
      getAuthenticatedAuthEntryRedirectFromParams(authResult.state, params, {
        isPaidSubscriber: authResult.context?.isPro ?? false,
      })
    );
  }

  // Stripe may return in a browser with no Jovie session. Keep the normal
  // protected-route redirect and show only a payment acknowledgement here.
  if (
    typeof params.redirect_url === 'string' &&
    params.redirect_url.startsWith(
      `${APP_ROUTES.BILLING_SUCCESS}?session_id=`
    ) &&
    params.continue_checkout !== '1'
  ) {
    const { SignedOutCheckout } = await import(
      '@/app/billing/success/SignedOutCheckout'
    );
    return <SignedOutCheckout returnTo={params.redirect_url} />;
  }

  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <SignInPageClient />
    </Suspense>
  );
}

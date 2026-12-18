'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { AuthLayout } from '@/features/auth';
import { AuthProviderButtonSlot } from '@/features/auth/AuthProviderButtons';
import { authClient } from '@/lib/auth/client';

export function IdentityPageClient() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id');
  const productName = clientId?.startsWith('logyourbody')
    ? 'LogYourBody'
    : 'your account';
  const [hydrated, setHydrated] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const oauthAttemptRef = useRef(0);

  useEffect(() => {
    setHydrated(true);
    const restoreSignInAction = (event: PageTransitionEvent) => {
      if (event.persisted) {
        oauthAttemptRef.current += 1;
        setPending(false);
      }
    };

    globalThis.addEventListener('pageshow', restoreSignInAction);
    return () =>
      globalThis.removeEventListener('pageshow', restoreSignInAction);
  }, []);

  async function signInWithApple() {
    const attempt = ++oauthAttemptRef.current;
    setPending(true);
    setError(null);
    try {
      const result = await authClient.signIn.social({ provider: 'apple' });
      if (result.error) {
        if (oauthAttemptRef.current !== attempt) return;

        setError('Apple sign in could not be started. Try again.');
        setPending(false);
      }
    } catch {
      if (oauthAttemptRef.current !== attempt) return;

      setError('Apple sign in could not be started. Try again.');
      setPending(false);
    }
  }

  return (
    <AuthLayout
      formTitle={`Continue to ${productName}`}
      showFooterPrompt={false}
      layoutVariant='split'
    >
      <div className='space-y-5' data-shared-identity-form>
        <div className='text-center lg:text-left'>
          <p className='text-sm text-secondary-token'>
            Use your Apple ID for a fast, private sign in.
          </p>
        </div>
        <AuthProviderButtonSlot
          provider='apple'
          disabled={!hydrated}
          pending={pending}
          onClick={signInWithApple}
        />

        <div className='min-h-8 text-center' aria-live='polite'>
          {error ? (
            <p className='text-sm text-error-text' role='alert'>
              {error}
            </p>
          ) : null}
        </div>
        <p className='text-center text-xs leading-5 text-secondary-token'>
          By continuing, you agree to the{' '}
          <Link
            href={APP_ROUTES.LEGAL_TERMS}
            className='focus-ring-themed rounded-sm underline underline-offset-2'
          >
            Terms
          </Link>{' '}
          and{' '}
          <Link
            href={APP_ROUTES.LEGAL_PRIVACY}
            className='focus-ring-themed rounded-sm underline underline-offset-2'
          >
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </AuthLayout>
  );
}

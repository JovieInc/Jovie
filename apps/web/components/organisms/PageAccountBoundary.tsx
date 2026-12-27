'use client';

import { Button } from '@jovie/ui';
import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { APP_ROUTES } from '@/constants/routes';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { useUserSafe } from '@/hooks/useJovieAuth';
import { authClient } from '@/lib/auth/client';
import {
  forgetTypedText,
  getPageAccountChange,
  observePageAccount,
  observeSessionUser,
  openPageAccount,
  type PageAccountChange,
  setPageArtist,
  subscribePageAccountChange,
} from '@/lib/auth/page-account.client';

const NO_CHANGE = () => null;

/**
 * Keeps a signed-in tab tied to the account it was opened for. When the
 * browser's session moves to another account, the page is removed and a notice
 * says why.
 */
export function PageAccountBoundary({
  accountId,
  sessionUserId,
  children,
}: {
  readonly accountId: string;
  readonly sessionUserId: string | null;
  readonly children: ReactNode;
}) {
  // Children can send a request before this component's effects run.
  useState(() => openPageAccount({ accountId, sessionUserId }));
  useIsomorphicLayoutEffect(() => {
    observePageAccount(accountId);
  }, [accountId]);
  useIsomorphicLayoutEffect(() => forgetTypedText, []);

  const { user } = useUserSafe();
  const liveUserId = user?.id ?? null;
  useIsomorphicLayoutEffect(() => {
    observeSessionUser(liveUserId);
  }, [liveUserId]);

  useEffect(() => {
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== 'visible') return;
      checking = true;
      try {
        const { data } = await authClient.getSession();
        observeSessionUser(data?.user.id ?? null);
      } catch {
        // The server still refuses the write if the account changed.
      } finally {
        checking = false;
      }
    };
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  const change = useSyncExternalStore(
    subscribePageAccountChange,
    getPageAccountChange,
    NO_CHANGE
  );
  return change ? <PageAccountNotice change={change} /> : children;
}

/** Tells later writes which artist this page is showing. */
export function PageArtist({ artistId }: { readonly artistId: string | null }) {
  useIsomorphicLayoutEffect(() => {
    setPageArtist(artistId);
  }, [artistId]);
  return null;
}

function noticeCopy({ reason, refused }: PageAccountChange) {
  if (reason === 'page-account-missing') {
    /* design: message */
    return {
      title: 'This page is out of date',
      message: "Your last change wasn't saved. Reload the page to continue.",
      action: 'Reload Page',
    };
  }
  if (reason === 'artist-changed') {
    return {
      title: 'You switched artists',
      message:
        "This page was open for another of your artists, so your last change wasn't saved.",
      action: 'Continue',
    };
  }
  return {
    title: "You're signed in to a different account",
    message: refused
      ? "This page was open for another account, so your last change wasn't saved."
      : 'This page was open for another account, so we cleared it.',
    action: 'Continue With This Account',
  };
}

export function PageAccountNotice({
  change,
}: {
  readonly change: PageAccountChange;
}) {
  const { title, message, action } = noticeCopy(change);
  const unsavedText =
    change.reason === 'artist-changed' ? change.unsavedText : null;
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle'
  );
  const copyLabel = {
    idle: 'Copy Unsaved Text',
    copied: 'Copied',
    failed: "Couldn't Copy. Try Again",
  }[copyState];

  return (
    <main
      className='relative isolate flex min-h-dvh flex-col items-center overflow-hidden bg-base px-5 pt-40 pb-12 text-center'
      data-testid='page-account-notice'
    >
      <div
        aria-hidden
        className='pointer-events-none absolute left-1/2 top-1/4 -z-10 aspect-square h-3/4 -translate-x-1/2 rounded-full bg-(image:--gradient-accent-blue) opacity-15 blur-3xl'
      />
      <BrandLogo aria-hidden tone='muted' className='absolute end-5 top-5' />
      <div className='w-full max-w-lg space-y-5'>
        <div className='space-y-2' role='alert'>
          <h1 className='text-3xl font-normal tracking-tight text-balance text-primary-token'>
            {title}
          </h1>
          <p className='text-app text-pretty text-tertiary-token'>{message}</p>
        </div>
        <div className='flex flex-wrap items-center justify-center gap-2'>
          <Button
            variant='primary'
            size='sm'
            onClick={() => {
              if (change.reason === 'account-changed') {
                window.location.assign(APP_ROUTES.DASHBOARD);
              } else {
                window.location.reload();
              }
            }}
          >
            {action}
          </Button>
          {unsavedText ? (
            <Button
              variant='tertiary'
              size='sm'
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(unsavedText);
                  setCopyState('copied');
                } catch {
                  setCopyState('failed');
                }
              }}
            >
              {copyLabel}
            </Button>
          ) : null}
        </div>
      </div>
    </main>
  );
}

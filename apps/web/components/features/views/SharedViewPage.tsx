'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { LogoLink } from '@/components/atoms/LogoLink';
import { APP_ROUTES } from '@/constants/routes';
import { fetchWithTimeout } from '@/lib/queries/fetch';
import type { SharedViewViewerState } from '@/lib/views/viewer-state';
import { SaveViewAction } from './SaveViewAction';
import { ViewAnalytics, ViewSignupCard } from './ViewAnalytics';

export function SharedViewPage({
  title,
  updatedAt,
  token,
  children,
  initialViewerState,
}: Readonly<{
  title: string;
  updatedAt: string;
  token: string;
  children: ReactNode;
  initialViewerState?: SharedViewViewerState;
}>) {
  const [state, setState] = useState<
    SharedViewViewerState | 'unavailable' | null
  >(initialViewerState ?? null);

  useEffect(() => {
    if (initialViewerState !== undefined) return;
    const controller = new AbortController();
    void fetchWithTimeout<{ state: SharedViewViewerState }>(
      `/api/views/${encodeURIComponent(token)}`,
      { cache: 'no-store', signal: controller.signal }
    ).then(
      ({ state }) => {
        if (!controller.signal.aborted) setState(state);
      },
      () => {
        if (!controller.signal.aborted) setState('unavailable');
      }
    );
    return () => controller.abort();
  }, [initialViewerState, token]);

  const signedIn =
    state !== null && state !== 'unavailable' && state !== 'anonymous';
  return (
    <div className='flex min-h-dvh bg-base text-primary-token'>
      {state !== null && state !== 'unavailable' ? (
        <ViewAnalytics signedIn={signedIn} />
      ) : null}
      <div
        aria-hidden='true'
        className='hidden w-14 shrink-0 border-r border-subtle bg-surface-0 md:block'
      />
      <div className='flex min-w-0 flex-1 flex-col'>
        <header className='flex items-center gap-3 border-b border-subtle px-4 py-3'>
          <LogoLink href='/' logoSize='xs' />
          <div className='min-w-0 flex-1'>
            <h1 className='truncate text-sm font-medium'>{title}</h1>
            <p className='text-2xs text-tertiary-token'>
              Updated <time dateTime={updatedAt}>{updatedAt.slice(0, 10)}</time>
            </p>
          </div>
          {signedIn ? (
            <SaveViewAction
              token={token}
              viewerOwnsView={state === 'owner' || state === 'saved'}
            />
          ) : state === 'anonymous' || state === 'unavailable' ? (
            <Link
              href={APP_ROUTES.SIGNIN}
              className='text-xs text-secondary-token hover:text-primary-token'
            >
              Sign in
            </Link>
          ) : null}
        </header>
        <main className='mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-6'>
          {state === 'anonymous' ? <ViewSignupCard /> : null}
          {children}
        </main>
      </div>
    </div>
  );
}

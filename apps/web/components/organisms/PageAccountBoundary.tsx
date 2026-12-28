'use client';

import dynamic from 'next/dynamic';
import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { useUserSafe } from '@/hooks/useJovieAuth';
import { authClient } from '@/lib/auth/client';
import {
  forgetTypedText,
  getPageAccountChange,
  observePageAccount,
  observeSessionUser,
  openPageAccount,
  setPageArtist,
  subscribePageAccountChange,
} from '@/lib/auth/page-account.client';

const NO_CHANGE = () => null;

// Few tabs ever show the notice, so it stays out of every page's first
// download. It is fetched once the page is up, so showing it needs no network.
const loadNotice = () =>
  import('./PageAccountNotice').then(module => module.PageAccountNotice);
const PageAccountNoticeLazy = dynamic(loadNotice, { ssr: false });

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
    void loadNotice().catch(() => undefined);
  }, []);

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
  return change ? <PageAccountNoticeLazy change={change} /> : children;
}

/** Tells later writes which artist this page is showing. */
export function PageArtist({ artistId }: { readonly artistId: string | null }) {
  useIsomorphicLayoutEffect(() => {
    setPageArtist(artistId);
  }, [artistId]);
  return null;
}

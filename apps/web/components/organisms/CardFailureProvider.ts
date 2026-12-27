'use client';

import dynamic from 'next/dynamic';
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useBillingStatusQuery } from '@/lib/queries';
import {
  OPresenceProvider,
  useOPresence,
} from './o-presence/OPresenceProvider';

const CardFailureContext = createContext({
  failed: false,
  /** A mounted Ask Jovie box shows the bar itself. */
  hosted: false,
  host: (): (() => void) => () => {},
});
export function useCardFailure() {
  return useContext(CardFailureContext).failed;
}

/** For a page's own Ask Jovie box: true means show `CardFailureBar` in it. */
export function useAskBoxCardFailure() {
  const { failed, host } = useContext(CardFailureContext);
  useEffect(() => host(), [host]);
  return failed;
}

// The shell asks on every page whether a card failed, and almost always hears
// no. The notice and the way to Stripe load only once the answer is yes. The
// placeholder holds the bar's height so the composer does not jump.
export const CardFailureBar = dynamic(
  () => import('./CardFailure').then(mod => ({ default: mod.CardFailureBar })),
  {
    ssr: false,
    loading: () =>
      createElement('div', { 'aria-hidden': true, className: 'min-h-14' }),
  }
);

/**
 * The bar on every page without its own Ask Jovie box. It sits in the frame's
 * flow under the page, so it never covers the page, a rail or the player.
 */
export function CardFailureDock() {
  const { failed, hosted } = useContext(CardFailureContext);
  const { pageComposerId, floating } = useOPresence();
  if (!failed || hosted || pageComposerId || floating.open) return null;
  return createElement(
    'div',
    { className: 'mx-auto w-full max-w-2xl shrink-0 px-3 pt-2 pb-3' },
    createElement(CardFailureBar)
  );
}

export function CardFailureProvider({
  children,
  enabled,
}: {
  readonly children: ReactNode;
  readonly enabled: boolean;
}) {
  const { data, isError } = useBillingStatusQuery({ enabled });

  const failed =
    enabled && !isError && !!data?.cardFailed && !data.isPro && !data.stale;
  const [hosts, setHosts] = useState(0);
  const host = useCallback(() => {
    setHosts(count => count + 1);
    return () => setHosts(count => count - 1);
  }, []);
  const hosted = hosts > 0;
  const value = useMemo(
    () => ({ failed, hosted, host }),
    [failed, hosted, host]
  );
  return createElement(
    OPresenceProvider,
    null,
    createElement(CardFailureContext.Provider, { value }, children)
  );
}

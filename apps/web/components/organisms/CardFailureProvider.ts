'use client';

import dynamic from 'next/dynamic';
import {
  createContext,
  createElement,
  Fragment,
  type ReactNode,
  useContext,
} from 'react';
import { useBillingStatusQuery } from '@/lib/queries';
import { OPresenceProvider } from './o-presence/OPresenceProvider';

const CardFailureContext = createContext(false);
export function useCardFailure() {
  return useContext(CardFailureContext);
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

const FloatingCardFailure = dynamic(
  () =>
    import('./CardFailure').then(mod => ({ default: mod.FloatingCardFailure })),
  { ssr: false }
);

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
  return createElement(
    OPresenceProvider,
    null,
    createElement(
      CardFailureContext.Provider,
      { value: failed },
      createElement(Fragment, null, children),
      failed ? createElement(FloatingCardFailure) : null
    )
  );
}

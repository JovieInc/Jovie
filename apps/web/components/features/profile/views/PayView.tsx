'use client';

import { useCallback, useEffect, useState } from 'react';
import { PaySection } from '@/components/organisms/PaySection';

export interface PayViewProps {
  readonly profileId?: string;
  readonly artistHandle: string;
  readonly venmoLink: string;
  readonly venmoUsername?: string | null;
  readonly amounts?: readonly number[];
  /** Use 'flat' inside drawers/sheets that already provide a surface. */
  readonly surface?: 'card' | 'flat';
  /**
   * When resolved server-side (e.g. /[username]/pay), skips the post-mount
   * capability fetch so the dial mounts once with zero reflow.
   */
  readonly initialStripeAvailable?: boolean;
}

/** The public Pay view shares the fixed-action dial with music Smart Links. */
export function PayView({
  profileId,
  artistHandle,
  venmoLink,
  venmoUsername,
  amounts = [5, 10, 20],
  surface = 'card',
  initialStripeAvailable,
}: PayViewProps) {
  const lookupKey = profileId
    ? `profileId=${encodeURIComponent(profileId)}`
    : `handle=${encodeURIComponent(artistHandle)}`;
  const [capabilityState, setCapabilityState] = useState<{
    key: string;
    profileId: string | null;
    resolved: boolean;
  }>(() =>
    initialStripeAvailable !== undefined
      ? {
          key: lookupKey,
          profileId: initialStripeAvailable && profileId ? profileId : null,
          resolved: true,
        }
      : { key: lookupKey, profileId: null, resolved: false }
  );
  const isCurrentLookup = capabilityState.key === lookupKey;
  const isCheckingMethods =
    initialStripeAvailable === undefined &&
    (!isCurrentLookup || !capabilityState.resolved);
  const checkoutProfileId =
    initialStripeAvailable !== undefined
      ? initialStripeAvailable && profileId
        ? profileId
        : null
      : isCurrentLookup
        ? capabilityState.profileId
        : null;

  useEffect(() => {
    if (initialStripeAvailable !== undefined) {
      return;
    }

    const controller = new AbortController();
    const loadCapability = async () => {
      try {
        const response = await fetch(`/api/tips/create-checkout?${lookupKey}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const result = await response.json();
        if (!controller.signal.aborted) {
          const eligibleId =
            profileId ||
            (typeof result.profileId === 'string' ? result.profileId : null);
          setCapabilityState({
            key: lookupKey,
            profileId:
              response.ok && result.available === true && eligibleId
                ? eligibleId
                : null,
            resolved: true,
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setCapabilityState({
            key: lookupKey,
            profileId: null,
            resolved: true,
          });
        }
      }
    };
    void loadCapability();
    return () => controller.abort();
  }, [initialStripeAvailable, lookupKey, profileId]);

  const startStripeCheckout = useCallback(
    async (amount: number) => {
      if (!checkoutProfileId) throw new Error('Checkout unavailable');
      const response = await fetch('/api/tips/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: checkoutProfileId,
          handle: artistHandle,
          amountCents: Math.round(amount * 100),
        }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.url !== 'string') {
        throw new Error('Unable to start checkout');
      }
      const destination = new URL(result.url);
      if (
        destination.protocol !== 'https:' ||
        destination.hostname !== 'checkout.stripe.com'
      ) {
        throw new Error('Checkout returned an invalid destination');
      }
      globalThis.location.assign(destination.toString());
    },
    [artistHandle, checkoutProfileId]
  );

  return (
    <PaySection
      handle={artistHandle}
      amounts={[...amounts]}
      venmoLink={venmoLink}
      venmoUsername={venmoUsername}
      onStripePayment={checkoutProfileId ? startStripeCheckout : undefined}
      surface={surface}
      isCheckingMethods={isCheckingMethods}
    />
  );
}

'use client';

import { useEffect, useRef } from 'react';
import { stageForFunnelPath } from '@/lib/acquisition/artist-offer-funnel';
import { publicEnv } from '@/lib/env-public';
import { discardResponseBody } from '@/lib/http/discard-response-body';
import { usePublicPathname } from '@/lib/navigation/use-public-pathname';
import {
  toRecordedAddress,
  toRecordedReferrer,
} from '@/lib/privacy/recorded-address';
import {
  clearAcquisitionId,
  getOrCreateAcquisitionId,
  isAnalyticsAllowed,
  rememberAcquisitionId,
} from '@/lib/tracking/consent';
import { isTipCheckoutReturn } from '@/lib/tracking/is-tip-checkout-return';

const FIRST_TOUCH_KEY = 'jovie_acquisition_first_touch_v1';

function withRecordedAddresses(
  firstTouch: Record<string, unknown>
): Record<string, unknown> {
  const { landingPath, referrer } = firstTouch;
  return {
    ...firstTouch,
    landingPath:
      typeof landingPath === 'string'
        ? toRecordedAddress(landingPath)
        : undefined,
    referrer:
      typeof referrer === 'string' ? toRecordedReferrer(referrer) : undefined,
  };
}

function captureAcquisition(): void {
  if (isTipCheckoutReturn(globalThis.location.pathname)) return;
  if (!isAnalyticsAllowed()) return;
  const acquisitionId = getOrCreateAcquisitionId();
  if (!acquisitionId) return;

  try {
    const stored = globalThis.localStorage?.getItem(FIRST_TOUCH_KEY);
    let firstTouch: Record<string, unknown>;
    if (stored) {
      firstTouch = JSON.parse(stored);
    } else {
      const query = new URLSearchParams(globalThis.location.search);
      firstTouch = {
        source: query.get('utm_source') ?? undefined,
        medium: query.get('utm_medium') ?? undefined,
        campaign: query.get('utm_campaign') ?? undefined,
        term: query.get('utm_term') ?? undefined,
        content: query.get('utm_content') ?? undefined,
        referrer: document.referrer || undefined,
        landingPath: `${globalThis.location.pathname}${globalThis.location.search}`,
        claimId: query.get('claim_id') ?? undefined,
        runId: query.get('run_id') ?? undefined,
        candidateId: query.get('candidate_id') ?? undefined,
        offerVersion: query.get('offer_version') ?? undefined,
      };
    }
    // Also cleans values an earlier version left in local storage.
    firstTouch = withRecordedAddresses(firstTouch);
    const recorded = JSON.stringify(firstTouch);
    if (recorded !== stored) {
      globalThis.localStorage?.setItem(FIRST_TOUCH_KEY, recorded);
    }

    fetch('/api/acquisition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      keepalive: true,
      body: JSON.stringify({
        acquisitionId,
        capturedAt: new Date().toISOString(),
        currentPath: toRecordedAddress(globalThis.location.pathname),
        firstTouch,
      }),
    })
      .then(async response => {
        if (!response.ok) {
          void discardResponseBody(response);
          return;
        }
        const result = await response.json();
        rememberAcquisitionId(result.acquisitionId);
      })
      .catch(() => undefined);
  } catch {
    // Restricted storage contexts remain unattributed.
  }
}

export function AcquisitionCapture() {
  const pathname = usePublicPathname();
  const initialPathname = useRef<string | null>(pathname);

  // Client-side navigation into a funnel page (e.g. /pricing) records its
  // stage. The initial load is already covered by the capture below.
  useEffect(() => {
    if (publicEnv.NEXT_PUBLIC_E2E_MODE === '1') return;
    if (pathname === initialPathname.current) return;
    initialPathname.current = null;
    if (stageForFunnelPath(pathname)) captureAcquisition();
  }, [pathname]);

  useEffect(() => {
    // Deterministic E2E and visual capture do not persist analytics evidence.
    // Avoid a keepalive request that prevents network-idle certification.
    if (publicEnv.NEXT_PUBLIC_E2E_MODE === '1') return;

    const reconcileConsent = () => {
      if (isAnalyticsAllowed()) captureAcquisition();
      else clearAcquisitionId();
    };
    let unsubscribe = globalThis.JVConsent?.onChange(reconcileConsent);
    const onConsentReady = () => {
      unsubscribe?.();
      unsubscribe = globalThis.JVConsent?.onChange(reconcileConsent);
    };
    globalThis.addEventListener('jvconsent:ready', onConsentReady);
    captureAcquisition();
    return () => {
      unsubscribe?.();
      globalThis.removeEventListener('jvconsent:ready', onConsentReady);
    };
  }, []);

  return null;
}

'use client';

import dynamic from 'next/dynamic';
import { MarketingDevice } from '@/components/marketing/device/MarketingDevice';
import { HOMEPAGE_PROFILE_PREVIEW_ARTIST } from '@/features/home/homepage-profile-preview-fixture';

// Prerendered on the server (same HTML, no layout shift); the profile
// surface's JS loads after hydration instead of in /pay's initial bundle.
const PayHeroScreen = dynamic(() => import('./PayHeroScreen'));

/**
 * The /pay hero: the real public profile with its pay sheet open, inside the
 * code-built marketing device. Decorative, so its content is inert.
 */
export function PayHeroDevice() {
  return (
    <MarketingDevice
      decorative
      label={`Pay sheet on a Jovie profile: pick an amount and pay ${HOMEPAGE_PROFILE_PREVIEW_ARTIST.name} with Venmo`}
      testId='pay-hero-product'
      className='md:mr-0'
    >
      <PayHeroScreen />
    </MarketingDevice>
  );
}

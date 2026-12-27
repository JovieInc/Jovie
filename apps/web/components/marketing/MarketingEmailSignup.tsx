'use client';

import { usePathname } from 'next/navigation';
import { ChangelogEmailSignup } from '@/app/(marketing)/changelog/ChangelogEmailSignup';
import { PRODUCT_UPDATES_STATUS_COPY } from '@/data/marketing/productUpdatesCopy';
import { isEditorialFooterCtaPath } from '@/lib/marketing/editorial-content-routes';

const SIGNUP_PAGES = new Set([
  '/about',
  '/support',
  '/artist-profile',
  '/artist-profiles',
  '/artist-notifications',
  '/pricing',
  '/pay',
  '/developers',
  '/launch',
  '/cli',
  '/ai',
  '/download',
  '/instant-merch',
  '/youtube-thumbnails',
]);

/** One product-update destination, with explicit consent on each public page. */
export function MarketingEmailSignup({
  broadcastAvailable = false,
}: {
  readonly broadcastAvailable?: boolean;
} = {}) {
  const pathname = usePathname();
  // The changelog CLI has no shared quota adapter for broadcasts yet.
  if (!broadcastAvailable || !pathname) return null;
  const editorial = isEditorialFooterCtaPath(pathname);
  if (!editorial && !SIGNUP_PAGES.has(pathname)) return null;

  return (
    <MarketingEmailSignupSection
      key={pathname}
      source={`marketing:${pathname}`}
    />
  );
}

const PRODUCT_UPDATES_COPY = {
  idleHeading: 'Get product updates',
  buttonLabel: 'Subscribe',
  consent: 'Unsubscribe anytime.',
  successHeading: 'Check your email',
  successDescription:
    'Confirm your subscription to receive Jovie product updates.',
  subscribedHeading: 'Product updates',
  subscribedDescription: PRODUCT_UPDATES_STATUS_COPY.alreadySubscribed,
} as const;

export function MarketingEmailSignupSection({
  source,
}: {
  readonly source: string;
}) {
  return (
    <div className='public-container border-t border-subtle py-8'>
      <ChangelogEmailSignup
        source={source}
        copy={PRODUCT_UPDATES_COPY}
        marketingSection
        marketingStrip
        deferSecurityCheck
        align='start'
      />
    </div>
  );
}

'use client';

import { usePathname } from 'next/navigation';
import { ChangelogEmailSignup } from '@/app/(marketing)/changelog/ChangelogEmailSignup';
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
  '/profile-personalization',
  '/download',
  '/instant-merch',
  '/youtube-thumbnails',
]);

/** One product-update destination, with explicit consent on each public page. */
export function MarketingEmailSignup() {
  const pathname = usePathname();
  if (!pathname) return null;
  const editorial = isEditorialFooterCtaPath(pathname);
  if (!editorial && !SIGNUP_PAGES.has(pathname)) return null;

  return (
    <MarketingEmailSignupSection
      key={pathname}
      source={`marketing:${pathname}`}
    />
  );
}

export function MarketingEmailSignupSection({
  source,
}: {
  readonly source: string;
}) {
  return (
    <div className='mx-auto w-full max-w-2xl px-6 py-12'>
      <ChangelogEmailSignup
        source={source}
        marketingSection
        deferSecurityCheck
      />
    </div>
  );
}

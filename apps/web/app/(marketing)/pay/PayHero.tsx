// @coverage-via apps/web/tests/unit/pay/pay-landing-system-b-source.test.tsx
import { MarketingFeatureHero } from '@/components/marketing';
import { PaySection } from '@/components/organisms/PaySection';
import { PAY_PAGE_COPY } from '@/data/marketing/payPageCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import {
  DEMO_ARTIST_PUBLIC_HANDLE,
  IVO_NAME,
} from '@/lib/demo-artist-releases';
import './PayHero.css';

const { hero } = PAY_PAGE_COPY;

/**
 * The live pay content, for looking at only. PaySection rather than PayView:
 * PayView asks the server whether the artist takes cards.
 */
function PaySheetPreview() {
  const title = `Pay ${IVO_NAME}`;
  return (
    <div role='img' aria-label={hero.productLabel} className='h-full'>
      <div inert className='h-full bg-(--profile-drawer-bg)'>
        <div className='pay-hero-preview flex flex-col items-center px-5 pt-6'>
          <p className='pb-6 text-mid font-semibold text-primary-token'>
            {title}
          </p>
          <PaySection
            handle={DEMO_ARTIST_PUBLIC_HANDLE}
            venmoLink='https://venmo.com/'
          />
        </div>
      </div>
    </div>
  );
}

export function PayHero() {
  return (
    <MarketingFeatureHero
      kind='phone'
      headingId='pay-hero-heading'
      owner='apps/web/app/(marketing)/pay/PayHero.tsx'
      title={hero.title}
      support={hero.support}
      primaryCta={getClaimProfileIntent()}
      quietLink={{ href: '#how-it-works', label: hero.quietLink }}
      mediaTestId='pay-hero'
    >
      <PaySheetPreview />
    </MarketingFeatureHero>
  );
}

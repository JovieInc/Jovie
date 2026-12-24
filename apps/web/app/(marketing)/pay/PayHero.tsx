// @coverage-via apps/web/tests/unit/pay/pay-landing-system-b-source.test.tsx
import { MarketingFeatureHero } from '@/components/marketing';
import { PaySheetPreview } from '@/components/marketing/PaySheetPreview';
import { PAY_PAGE_COPY } from '@/data/marketing/payPageCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import './PayHero.css';

const { hero } = PAY_PAGE_COPY;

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
      <PaySheetPreview label={hero.productLabel} className='pay-hero-preview' />
    </MarketingFeatureHero>
  );
}

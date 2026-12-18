/**
 * Elyx harness: the pricing plans exactly as /pricing mounts them.
 *
 * MarketingPricingPlans takes most of its /pricing look (joined panel, subgrid
 * rows, CTA treatment) from `.system-b-pricing-page` / `.system-b-pricing-plans`
 * ancestors that PricingRecipeBody provides. Placing the bare component on the
 * canvas would show a look production never renders, so the canvas places this.
 * Keep the wrappers in step with components/organisms/PricingRecipeBody.tsx.
 */
import {
  MarketingPricingPlans,
  type MarketingPricingVariant,
} from '@/components/features/pricing/MarketingPricingPlans';

export function PricingSection({
  mode = 'expanded',
  variant = 'tier-cards-neutral',
}: Readonly<{
  mode?: 'compact' | 'expanded';
  variant?: MarketingPricingVariant;
}>) {
  return (
    <div className='system-b-pricing-page'>
      <div className='system-b-pricing-plans'>
        <MarketingPricingPlans mode={mode} variant={variant} />
      </div>
    </div>
  );
}

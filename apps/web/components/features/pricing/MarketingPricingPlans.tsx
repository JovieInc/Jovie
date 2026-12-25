import { Button } from '@jovie/ui';
import Link from 'next/link';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import {
  getMarketingPlanCtaLabel,
  getMarketingPlanHref,
  getVisibleMarketingPricingPlans,
  isMarketingPlanActive,
  type MarketingPricingPlan,
} from '@/data/marketingPricingPlans';
import { claims } from '@/lib/billing/offer';
import {
  ARTIST_VISIBILITY_OFFER_CONTRACT_ID,
  getPublicPriceClaim,
} from '@/lib/billing/offer-truth';
import { cn } from '@/lib/utils';
import { LockedPlanPrice } from './LockedPlanPrice';

type MarketingPricingMode = 'compact' | 'expanded';

/** `line` drops contact-only plans from the row into one quiet roster line. */
type MarketingContactPlans = 'card' | 'line';

const PAID_PLAN_FEATURES_LEAD = 'Everything in Free, plus';
const ROSTER_CONTACT_PROMPT = 'Managing a roster?';
const ROSTER_CONTACT_LABEL = 'Contact us.';

export const MARKETING_PRICING_VARIANTS = [
  'tier-cards-neutral',
  'tier-cards-recommended',
] as const;

export type MarketingPricingVariant =
  (typeof MARKETING_PRICING_VARIANTS)[number];

const RECOMMENDED_PLAN_ID = 'pro';

function MarketingPricingPlanCard({
  mode,
  plan,
  variant,
}: Readonly<{
  mode: MarketingPricingMode;
  plan: MarketingPricingPlan;
  variant: MarketingPricingVariant;
}>) {
  const active = isMarketingPlanActive(plan.id);
  const recommended =
    variant === 'tier-cards-recommended' && plan.id === RECOMMENDED_PLAN_ID;
  const buttonVariant = recommended
    ? 'primary'
    : variant === 'tier-cards-neutral'
      ? 'secondary'
      : 'ghost';

  const paid = plan.id === RECOMMENDED_PLAN_ID;
  // Rendered from the single offer source. Empty when the trial is off.
  const trialCopy = paid
    ? claims(['trial.summary', 'trial.no_card', 'trial.ends_to_free'])
    : '';

  return (
    <article
      data-testid={`marketing-pricing-plan-${plan.id}`}
      data-plan-active={active ? 'true' : 'false'}
      data-recommended={recommended ? 'true' : 'false'}
      data-accent={recommended ? 'true' : undefined}
      className={cn(
        'marketing-pricing-plan-card',
        recommended && 'marketing-pricing-plan-card--recommended',
        mode === 'expanded' && 'marketing-pricing-plan-card--expanded'
      )}
    >
      <div
        className='marketing-pricing-plan-card__topline'
        aria-hidden='true'
      />
      <div className='marketing-pricing-plan-card__header'>
        <p className='marketing-pricing-plan-card__name'>{plan.name}</p>
        {paid ? null : (
          <p className='marketing-pricing-plan-card__body'>{plan.body}</p>
        )}
      </div>

      <div className='marketing-pricing-plan-card__pricing'>
        <p className='marketing-pricing-plan-card__price'>
          {paid ? (
            <LockedPlanPrice price={plan.price} cadence={plan.cadence} />
          ) : (
            <>
              {plan.price}
              {plan.cadence ? <span>{plan.cadence}</span> : null}
            </>
          )}
        </p>
        {trialCopy ? (
          <p
            className='marketing-pricing-plan-card__trial'
            data-testid='pricing-trial-note'
          >
            {trialCopy}
          </p>
        ) : null}
      </div>

      <div className='marketing-pricing-plan-card__action'>
        <Button
          variant={buttonVariant}
          size='lg'
          className='marketing-pricing-plan-card__cta'
          asChild
        >
          <Link href={getMarketingPlanHref(plan.id)} prefetch={false}>
            {getMarketingPlanCtaLabel(plan)}
          </Link>
        </Button>
        {paid ? (
          <p className='marketing-pricing-plan-card__terms'>{plan.body}</p>
        ) : null}
      </div>

      {plan.features.length > 0 ? (
        <div className='marketing-pricing-plan-card__includes'>
          {paid ? (
            <p className='marketing-pricing-plan-card__features-lead'>
              {PAID_PLAN_FEATURES_LEAD}
            </p>
          ) : null}
          <ul className='marketing-pricing-plan-card__features'>
            {plan.features.map(feature => (
              <li key={feature}>
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

export function MarketingPricingPlans({
  mode = 'compact',
  className,
  variant,
  contactPlans = 'card',
}: Readonly<{
  mode?: MarketingPricingMode;
  className?: string;
  variant: MarketingPricingVariant;
  contactPlans?: MarketingContactPlans;
}>) {
  const visiblePlans = getVisibleMarketingPricingPlans();
  const contactLine = contactPlans === 'line';
  const cardPlans = contactLine
    ? visiblePlans.filter(plan => getPublicPriceClaim(plan.id).selfService)
    : visiblePlans;
  const contactPlan = contactLine
    ? visiblePlans.find(plan => !getPublicPriceClaim(plan.id).selfService)
    : undefined;

  return (
    <div
      data-offer-contract={ARTIST_VISIBILITY_OFFER_CONTRACT_ID}
      data-pen-contract={MARKETING_PEN_CONTRACT_IDS.section.pricing}
      data-marketing-section='pricing'
      data-marketing-variant={variant}
      className={cn(
        'marketing-pricing-plans',
        `marketing-pricing-plans--${mode}`,
        className
      )}
    >
      {cardPlans.map(plan => (
        <MarketingPricingPlanCard
          key={plan.id}
          mode={mode}
          plan={plan}
          variant={variant}
        />
      ))}
      {contactPlan ? (
        <p
          className='marketing-pricing-plans__contact'
          data-testid='marketing-pricing-roster-contact'
        >
          {ROSTER_CONTACT_PROMPT}{' '}
          <Link href={getMarketingPlanHref(contactPlan.id)} prefetch={false}>
            {ROSTER_CONTACT_LABEL}
          </Link>
        </p>
      ) : null}
    </div>
  );
}

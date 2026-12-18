// @coverage-via apps/web/tests/unit/pay/pay-landing-system-b-source.test.tsx
import {
  MarketingContainer,
  MarketingHero,
  MarketingPageShell,
} from '@/components/marketing';
import { MarketingPhoneImage } from '@/components/marketing/MarketingPhoneImage';
import { ClaimHandleForm } from '@/features/home/claim-handle';

/* -------------------------------------------------------------------------- */
/*  Hero                                                                      */
/* -------------------------------------------------------------------------- */

/** Hero copy: kicker, headline, lede and the one claim action. */
function PayHeroCopy() {
  return (
    <div className='flex flex-col items-start'>
      <div className='w-full'>
        <p className='homepage-section-eyebrow'>Pay</p>
        {/* ui-casing-allow: marketing display headline */}
        {/* eslint-disable @jovie/canonical-ui-label-casing -- Preserve approved sentence-case marketing copy while adding binding evidence. */}
        <h1
          id='pay-hero-heading'
          className='marketing-h1-linear mt-6 max-w-2xl text-primary-token'
        >
          Turn every payment into a follower.
        </h1>
        {/* eslint-enable @jovie/canonical-ui-label-casing */}

        <p className='marketing-lead-linear mt-6 max-w-[33rem] text-secondary-token'>
          Scan the code, pay in seconds, and land on a Jovie profile that keeps
          the relationship going after the moment ends.
        </p>

        <div className='mt-8 w-full max-w-[29rem] text-left'>
          <ClaimHandleForm />
        </div>

        <p className='mt-4 text-[length:var(--linear-label-size)] text-tertiary-token'>
          Free forever. No credit card required.
        </p>
      </div>
    </div>
  );
}

function TipsHero() {
  return (
    <section
      className='marketing-hero-dock marketing-hero-dock--inset relative overflow-hidden'
      data-testid='marketing-section-hero'
      data-marketing-variant='split-claim-card'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
    >
      <div className='hero-glow pointer-events-none absolute inset-0' />
      <MarketingHero
        variant='split'
        className='items-center text-left'
        headingId='pay-hero-heading'
        testId='pay-hero'
      >
        <PayHeroCopy />

        {/* The real pay sheet from the profile (?mode=pay), cropped to the
            sheet so its amount chips and Venmo action read at hero size. */}
        <div
          data-testid='pay-hero-product'
          className='relative mx-auto aspect-4/5 w-full max-w-sm overflow-hidden rounded-3xl border border-subtle bg-surface-0 shadow-card md:mr-0'
        >
          <MarketingPhoneImage
            scenarioId='tim-white-profile-pay-mobile'
            altOverride='Pay sheet on a Jovie profile: pick $5, $10 or $20 and continue with Venmo'
            fill
            priority
            sizes='(min-width: 768px) 24rem, 90vw'
            className='rounded-none object-cover object-bottom'
          />
        </div>
      </MarketingHero>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  How It Works                                                              */
/* -------------------------------------------------------------------------- */

const STEPS = [
  {
    title: 'Get your QR code',
    description:
      'We generate a unique QR code linked to your Jovie profile. Print it for a tip jar, a counter, or a table, anywhere someone is ready to pay you.',
  },
  {
    title: 'They scan and pay',
    description:
      'Someone scans the code, pays in seconds, and lands on your profile. No app download required. Works with any phone camera.',
  },
  {
    title: "You get their email, they get what's next",
    description:
      'You capture their contact info. They get an automatic thank-you with links to whatever you want them to see next.',
  },
] as const;

function HowItWorksSection() {
  return (
    <section
      className='relative z-10 bg-surface-page pt-(--linear-section-pt-lg) pb-(--linear-section-pb-md)'
      data-testid='marketing-section-how-it-works'
      data-marketing-variant='3-step-strip'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
    >
      <MarketingContainer width='landing'>
        <div>
          <div className='homepage-section-intro'>
            <div>
              <p className='homepage-section-eyebrow'>How it works</p>
              {/* ui-casing-allow: marketing display headline */}
              <h2 className='marketing-h2-linear mt-6 max-w-[12ch] text-primary-token'>
                Three steps to your first follower.
              </h2>
            </div>
            <div className='homepage-section-copy'>
              <p className='marketing-lead-linear text-secondary-token'>
                Put a QR code where people already pay, capture their contact
                info, and send them directly to what matters most without
                another tool in the loop.
              </p>
            </div>
          </div>

          <ol className='homepage-section-stack grid list-none grid-cols-1 gap-6 p-0 md:grid-cols-3'>
            {STEPS.map((step, i) => (
              <li
                key={step.title}
                className='homepage-surface-card relative flex flex-col rounded-[1rem] p-7 text-left'
              >
                {/* Order is carried by the <ol>; the count stays in the DOM for
                    assistive tech and is never visible text. */}
                <span className='sr-only'>Step {i + 1}</span>
                <h3 className='text-balance text-lg font-medium tracking-tight text-primary-token'>
                  {step.title}
                </h3>
                <p className='mt-3 text-sm leading-relaxed text-secondary-token'>
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </MarketingContainer>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Benefits                                                                  */
/* -------------------------------------------------------------------------- */

const BENEFITS = [
  {
    title: 'Give fans a way to support you',
    description:
      'Share your Jovie QR code or profile. Fans can open your Venmo link or, where available, tip by card.',
  },
  {
    title: 'Thank-you links you choose',
    description:
      'When you set it up, supporters can get a thank-you with links to your music, site, or next release.',
  },
  {
    title: 'Simple handoff',
    description:
      'One QR or profile link at the counter or on stage. No extra app for them to install.',
  },
] as const;

function BenefitsSection() {
  return (
    <section
      className='relative z-10 bg-base pt-(--linear-section-pt-md) pb-(--linear-section-pb-md)'
      data-testid='marketing-section-feature-grid'
      data-marketing-variant='3-large'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
      data-marketing-occurrence='benefits'
    >
      <MarketingContainer width='landing'>
        <div>
          <div className='marketing-divider mb-14' />

          <div className='homepage-section-intro'>
            <div>
              <p className='homepage-section-eyebrow'>Why it matters</p>
              {/* ui-casing-allow: marketing display headline */}
              <h2 className='marketing-h2-linear mt-6 max-w-[11ch] text-primary-token xl:leading-tight'>
                Payments are just the beginning.
              </h2>
            </div>
            <div className='homepage-section-copy'>
              <p className='marketing-lead-linear text-secondary-token'>
                Every dollar someone drops in your jar is a signal. Jovie helps
                you act on it while the moment is still warm.
              </p>
            </div>
          </div>

          <div className='homepage-section-stack grid grid-cols-1 gap-6 md:grid-cols-3'>
            {BENEFITS.map(benefit => (
              <div
                key={benefit.title}
                className='homepage-surface-card flex flex-col rounded-[1rem] p-7'
              >
                <h3 className='text-balance text-base font-medium tracking-tight text-primary-token'>
                  {benefit.title}
                </h3>
                <p className='mt-3 text-sm leading-relaxed text-secondary-token'>
                  {benefit.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </MarketingContainer>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Social Proof / Use Cases                                                  */
/* -------------------------------------------------------------------------- */

const USE_CASES = [
  // ui-casing-allow: marketing display label
  'Market stalls',
  // ui-casing-allow: marketing display label
  'Service providers',
  // ui-casing-allow: marketing display label
  'Live events',
  // ui-casing-allow: marketing display label
  'Pop-up shops',
] as const;

function SocialProofSection() {
  return (
    <section
      className='relative z-10 bg-surface-page pt-(--linear-section-pt-md) pb-(--linear-section-pb-md)'
      data-testid='marketing-section-feature-grid'
      data-marketing-variant='4-equal'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
      data-marketing-occurrence='use-cases'
    >
      <MarketingContainer width='landing'>
        <div>
          <div className='homepage-section-intro'>
            <div>
              <p className='homepage-section-eyebrow'>
                Built for getting paid in person
              </p>
              {/* ui-casing-allow: marketing display headline */}
              <h2 className='marketing-h2-linear mt-6 max-w-[12ch] text-primary-token'>
                Perfect for every setup.
              </h2>
            </div>
            <div className='homepage-section-copy'>
              <p className='marketing-lead-linear text-secondary-token'>
                Whether you are behind a counter or on a stage, Jovie turns a
                moment of payment into a reachable audience.
              </p>
            </div>
          </div>

          <ul className='homepage-section-stack grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2'>
            {USE_CASES.map(label => (
              <li
                key={label}
                className='border-t border-subtle pt-3 text-sm font-medium text-primary-token'
              >
                {label}
              </li>
            ))}
          </ul>
        </div>
      </MarketingContainer>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Final CTA                                                                 */
/* -------------------------------------------------------------------------- */

function TipsFinalCTA() {
  return (
    <section
      className='relative z-10 bg-surface-page pt-(--linear-section-pt-lg) pb-(--linear-section-pb-lg)'
      data-testid='marketing-section-cta'
      data-marketing-variant='final-single-claim'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
    >
      <MarketingContainer width='landing'>
        <div className='marketing-divider mb-12' />

        <div className='grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start'>
          <div className='max-w-[31rem]'>
            <p className='homepage-section-eyebrow'>Claim your handle</p>
            {/* ui-casing-allow: marketing display headline */}
            <h2 className='marketing-h2-linear mt-6 text-primary-token'>
              Start turning payments into followers.
            </h2>
            <p className='mt-4 marketing-lead-linear text-secondary-token'>
              Keep the QR code simple, the follow-up automatic, and the next
              step clear.
            </p>
          </div>

          <div className='homepage-surface-card rounded-[1rem] p-2'>
            <ClaimHandleForm />
          </div>
        </div>
      </MarketingContainer>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Main Export                                                               */
/* -------------------------------------------------------------------------- */

export function PayLanding() {
  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <TipsHero />
      <HowItWorksSection />
      <BenefitsSection />
      <SocialProofSection />
      <TipsFinalCTA />
    </MarketingPageShell>
  );
}

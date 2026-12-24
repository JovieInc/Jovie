// @coverage-via apps/web/tests/unit/pay/pay-landing-system-b-source.test.tsx
import type { ReactNode } from 'react';
import {
  MarketingContainer,
  MarketingHero,
  MarketingPageShell,
} from '@/components/marketing';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import { MarketingPhoneImage } from '@/components/marketing/MarketingPhoneImage';
import { PAY_PAGE_COPY } from '@/data/marketing/payPageCopy';
import { ClaimHandleForm } from '@/features/home/claim-handle';
import {
  getProductShot,
  type ProductShotId,
} from '@/lib/screenshots/product-shots';
import { cn } from '@/lib/utils';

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
/*  Below the first screen: one real picture per section                      */
/* -------------------------------------------------------------------------- */

const { howItWorks, benefits, useCases, close } = PAY_PAGE_COPY;

const SECTION_CLASS = 'relative z-10 py-(--mk-section-gap-mobile) lg:py-20';

function SectionCopy({
  title,
  support,
}: Readonly<{ title: string; support: string }>) {
  return (
    <div className='max-w-2xl'>
      <h2 className='marketing-type-section text-balance text-primary-token'>
        {title}
      </h2>
      <p className='marketing-type-lede mt-4 max-w-xl text-pretty text-secondary-token'>
        {support}
      </p>
    </div>
  );
}

/** A product picture captured from the live component (product-shots.ts). */
function PayShot({
  id,
  sizes,
  className,
}: Readonly<{ id: ProductShotId; sizes: string; className?: string }>) {
  const shot = getProductShot(id);
  return (
    <ImageryStage
      src={shot.webp}
      alt={shot.alt}
      width={shot.width}
      height={shot.height}
      sizes={sizes}
      quality={85}
      // The panel already frames the picture; drop the global image hairline.
      className={cn('h-auto w-full outline-none', className)}
    />
  );
}

/** Copy on the first screen's left edge, the picture on its right edge. */
function CopyWithPicture({
  copy,
  children,
}: Readonly<{ copy: ReactNode; children: ReactNode }>) {
  return (
    <div className='grid items-center gap-10 lg:grid-cols-2'>
      <div>{copy}</div>
      <div className='w-full max-w-sm lg:justify-self-end'>{children}</div>
    </div>
  );
}

function HowItWorksSection() {
  return (
    <section
      id='how-it-works'
      className={SECTION_CLASS}
      data-testid='marketing-section-how-it-works'
      data-marketing-variant='3-step-strip'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
    >
      <MarketingContainer width='page'>
        <CopyWithPicture
          copy={
            <>
              <SectionCopy
                title={howItWorks.title}
                support={howItWorks.support}
              />
              <ol className='mt-8 flex list-none flex-col gap-3 p-0'>
                {howItWorks.steps.map((step, i) => (
                  <li key={step}>
                    {/* Order is carried by the <ol>; the count stays in the DOM
                        for assistive tech and is never visible text. */}
                    <span className='sr-only'>Step {i + 1}</span>
                    <h3 className='text-balance text-base font-medium text-primary-token'>
                      {step}
                    </h3>
                  </li>
                ))}
              </ol>
            </>
          }
        >
          <div className='rounded-3xl bg-surface-1 px-4 pt-2 pb-6'>
            <PayShot id='pay-qr-code' sizes='(min-width: 640px) 24rem, 90vw' />
          </div>
        </CopyWithPicture>
      </MarketingContainer>
    </section>
  );
}

function BenefitsSection() {
  return (
    <section
      className={SECTION_CLASS}
      data-testid='marketing-section-feature-split'
      data-marketing-variant='editorial'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
      data-marketing-occurrence='benefits'
    >
      <MarketingContainer width='page'>
        <CopyWithPicture
          copy={
            <SectionCopy title={benefits.title} support={benefits.support} />
          }
        >
          <div className='overflow-hidden rounded-3xl border border-subtle'>
            <PayShot
              id='pay-profile-phone'
              sizes='(min-width: 640px) 24rem, 90vw'
            />
          </div>
        </CopyWithPicture>
      </MarketingContainer>
    </section>
  );
}

function UseCasesSection() {
  return (
    <section
      className={SECTION_CLASS}
      data-testid='marketing-section-feature-split'
      data-marketing-variant='editorial'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
      data-marketing-occurrence='use-cases'
    >
      <MarketingContainer width='page'>
        <SectionCopy title={useCases.title} support={useCases.support} />
        <div className='mt-12 overflow-hidden rounded-3xl border border-subtle'>
          <PayShot
            id='pay-audience'
            sizes='(min-width: 1248px) 75rem, 95vw'
            className='max-md:hidden'
          />
          <PayShot
            id='pay-audience-narrow'
            sizes='90vw'
            className='md:hidden'
          />
        </div>
        <ul className='mt-10 flex list-none flex-wrap gap-x-10 gap-y-3 p-0'>
          {useCases.labels.map(label => (
            <li key={label} className='text-base text-secondary-token'>
              {label}
            </li>
          ))}
        </ul>
      </MarketingContainer>
    </section>
  );
}

function TipsFinalCTA() {
  return (
    <section
      className={SECTION_CLASS}
      data-testid='marketing-section-cta'
      data-marketing-variant='final-single-claim'
      data-marketing-owner='apps/web/components/features/pay/PayLanding.tsx'
    >
      <MarketingContainer width='page'>
        <SectionCopy title={close.title} support={close.support} />
        <div className='mt-8 w-full max-w-md'>
          <ClaimHandleForm />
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
      <UseCasesSection />
      <TipsFinalCTA />
    </MarketingPageShell>
  );
}

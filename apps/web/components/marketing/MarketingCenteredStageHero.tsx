import { Button } from '@jovie/ui';
import Link from 'next/link';
import { isValidElement, type ReactElement } from 'react';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import { cn } from '@/lib/utils';
import { MarketingHero } from './MarketingHero';
import {
  MarketingProductStage,
  type MarketingProductStageProps,
} from './MarketingProductStage';

export interface MarketingHeroLink {
  readonly href: string;
  readonly label: string;
  readonly prefetch?: boolean;
}

interface MarketingHeroCopyProps {
  readonly align: 'left' | 'center';
  readonly headingId: string;
  readonly title: string;
  readonly support: string;
  /** A link, or a ready-made primary button such as a tracked download. */
  readonly primaryCta: MarketingHeroLink | ReactElement;
  readonly quietLink?: MarketingHeroLink;
}

/**
 * The shared feature-hero copy (JOV-17951): a headline of two lines at
 * most, one sentence, one white button and one quiet link.
 */
export function MarketingHeroCopy({
  align,
  headingId,
  title,
  support,
  primaryCta,
  quietLink,
}: Readonly<MarketingHeroCopyProps>) {
  const centered = align === 'center';
  return (
    <>
      <h1
        id={headingId}
        data-wrap='editorial-title'
        className='marketing-h1-max-two-lines marketing-type-display text-balance text-primary-token'
      >
        {title}
      </h1>
      <p
        className={cn(
          'marketing-type-lede text-secondary-token',
          centered ? 'mt-6 max-w-2xl text-balance' : 'mt-5 text-pretty'
        )}
      >
        {support}
      </p>
      <div
        className={cn(
          'mt-8 flex flex-wrap items-center gap-x-6 gap-y-3',
          centered && 'justify-center'
        )}
      >
        {isValidElement(primaryCta) ? (
          primaryCta
        ) : (
          <Button asChild variant='primary' size='md'>
            <Link
              href={primaryCta.href}
              prefetch={resolveMarketingAuthPrefetch(
                primaryCta.href,
                primaryCta.prefetch
              )}
              data-primary-action='true'
            >
              {primaryCta.label}
            </Link>
          </Button>
        )}
        {quietLink ? (
          <Link
            href={quietLink.href}
            prefetch={quietLink.prefetch}
            className='focus-ring-themed rounded-full text-sm text-secondary-token underline-offset-4 hover:text-primary-token hover:underline'
          >
            {quietLink.label}
          </Link>
        ) : null}
      </div>
    </>
  );
}

export interface MarketingCenteredStageHeroProps {
  readonly headingId: string;
  /** Repo path of the page component, for the section owner contract. */
  readonly owner: string;
  readonly title: string;
  readonly support: string;
  /** A link, or a ready-made primary button such as a tracked download. */
  readonly primaryCta: MarketingHeroLink | ReactElement;
  readonly quietLink?: MarketingHeroLink;
  readonly stageTestId: string;
  readonly stageFit?: MarketingProductStageProps['fit'];
  /** The live product component shown on the stage. */
  readonly children: React.ReactNode;
  /** Quiet content after the stage, such as related links. */
  readonly footer?: React.ReactNode;
}

/**
 * Centred-stage hero (JOV-17951): headline, one line, one white button and
 * one quiet link, centred over one full-width lit stage holding the live
 * product. The shared hero for /product/* feature pages and /smart-links.
 */
export function MarketingCenteredStageHero({
  headingId,
  owner,
  title,
  support,
  primaryCta,
  quietLink,
  stageTestId,
  stageFit,
  children,
  footer,
}: Readonly<MarketingCenteredStageHeroProps>) {
  return (
    <div
      data-accent='ion'
      className='marketing-hero-dock marketing-hero-dock--inset relative overflow-hidden'
    >
      <MarketingHero
        variant='centered'
        headingId={headingId}
        testId='marketing-section-hero'
        sectionVariant='centered-stage'
        sectionOwner={owner}
      >
        <MarketingHeroCopy
          align='center'
          headingId={headingId}
          title={title}
          support={support}
          primaryCta={primaryCta}
          quietLink={quietLink}
        />
        <MarketingProductStage testId={stageTestId} fit={stageFit}>
          {children}
        </MarketingProductStage>
        {footer}
      </MarketingHero>
    </div>
  );
}

import { Button } from '@jovie/ui';
import Link from 'next/link';
import { Fragment, isValidElement, type ReactElement } from 'react';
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
  readonly align?: 'left' | 'center';
  readonly headingId: string;
  readonly title: string;
  readonly support: string;
  /** A link, or a ready-made primary button such as a tracked download. */
  readonly primaryCta: MarketingHeroLink | ReactElement;
  readonly quietLink?: MarketingHeroLink;
  /** One quiet line under the buttons, such as a plan or platform note. */
  readonly note?: string;
}

/**
 * A "\n" in the title marks the preferred break between its two lines. It
 * renders as a space and a line break that shows only from 360px, so the
 * narrowest phones wrap the headline on their own.
 */
function HeroTitle({ title }: Readonly<{ title: string }>) {
  const lines = title.split('\n');
  return lines.map((line, index) =>
    index === 0 ? (
      line
    ) : (
      <Fragment key={line}>
        {' '}
        <br className='marketing-h1-break' />
        {line}
      </Fragment>
    )
  );
}

/**
 * The shared feature-hero copy (JOV-17951): a headline of two lines at
 * most, one sentence, one white button and one quiet link.
 */
export function MarketingHeroCopy({
  align = 'center',
  headingId,
  title,
  support,
  primaryCta,
  quietLink,
  note,
}: Readonly<MarketingHeroCopyProps>) {
  const centered = align === 'center';
  return (
    <>
      <h1
        id={headingId}
        data-wrap='editorial-title'
        className='marketing-h1-max-two-lines marketing-type-display text-balance text-primary-token'
      >
        <HeroTitle title={title} />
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
            className='marketing-quiet-link focus-ring-themed'
          >
            {quietLink.label}
          </Link>
        ) : null}
      </div>
      {note ? <p className='mt-4 text-sm text-tertiary-token'>{note}</p> : null}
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
  /** One quiet line under the buttons. */
  readonly note?: string;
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
  note,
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
          headingId={headingId}
          title={title}
          support={support}
          primaryCta={primaryCta}
          quietLink={quietLink}
          note={note}
        />
        <MarketingProductStage testId={stageTestId} fit={stageFit}>
          {children}
        </MarketingProductStage>
        {footer}
      </MarketingHero>
    </div>
  );
}

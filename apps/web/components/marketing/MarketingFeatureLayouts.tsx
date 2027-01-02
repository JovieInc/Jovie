import { Button, Input } from '@jovie/ui';
import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import { cn } from '@/lib/utils';
import {
  type MarketingHeroLink,
  MarketingPrimaryCta,
} from './MarketingCenteredStageHero';
import './MarketingStory.css';

interface Words {
  readonly headingId: string;
  readonly title: ReactNode;
  readonly support: string;
  readonly hero?: boolean;
}

export function MarketingWords({ headingId, title, support, hero }: Words) {
  const Heading = hero ? 'h1' : 'h2';
  return (
    <div className='story-words'>
      <Heading id={headingId} data-wrap='editorial-title'>
        {title}
      </Heading>
      <p>{support}</p>
    </div>
  );
}

export function MarketingFeatureWide({
  children,
  owner,
  section = 'feature-layout',
  variant,
  ...words
}: Words & {
  readonly children: ReactNode;
  readonly owner: string;
  readonly variant?: 'wide-under';
  readonly section?:
    | 'capture'
    | 'feature-layout'
    | 'product-gallery'
    | 'feature-split';
}) {
  return (
    <section
      aria-labelledby={words.headingId}
      data-accent='ion'
      data-marketing-owner={owner}
      data-marketing-variant={
        variant ??
        (section === 'product-gallery'
          ? 'release-rail'
          : section === 'feature-split'
            ? 'phone-right'
            : section === 'capture'
              ? 'product-demo'
              : undefined)
      }
      data-testid={`marketing-section-${section}`}
      className='story-wide'
    >
      <MarketingWords {...words} />
      {children}
    </section>
  );
}

export function MarketingPhoneFrame({
  children,
  className = '',
}: Readonly<{ children: ReactNode; className?: string }>) {
  return <div className={`story-phone ${className}`}>{children}</div>;
}

export function MarketingArtistClose(
  props:
    | Readonly<{
        words: Words;
        owner: string;
        primaryCta: MarketingHeroLink;
        backdrop: ReactNode;
      }>
    | Record<string, never>
) {
  const { claim } = HOMEPAGE_EDITORIAL_COPY;
  const words = props.words ?? {
    headingId: 'artist-close-title',
    title: claim.headline,
    support: claim.subhead,
  };
  return (
    <section
      id={props.words ? undefined : 'request-invite'}
      aria-labelledby={words.headingId}
      className={cn('story-close', props.words && 'story-close--artwork')}
      data-testid='marketing-section-cta'
      data-marketing-owner={
        props.words
          ? props.owner
          : 'apps/web/components/marketing/MarketingFeatureLayouts.tsx'
      }
      data-marketing-variant='final-single-claim'
      data-accent={props.words ? undefined : 'ion'}
    >
      {props.words ? props.backdrop : null}
      <MarketingWords {...words} />
      {props.words ? (
        <div className='story-feature-action'>
          <MarketingPrimaryCta primaryCta={props.primaryCta} />
        </div>
      ) : (
        <>
          <form
            data-testid='homepage-claim-entry'
            action={APP_ROUTES.START}
            method='get'
            aria-label={claim.formLabel}
          >
            <Button
              variant='ghost'
              type='submit'
              aria-label={claim.submitLabel}
              data-testid='homepage-close-cta'
            >
              <Search aria-hidden size={20} />
            </Button>
            <Input
              name='artist_name'
              type='search'
              enterKeyHint='search'
              aria-labelledby='artist-close-title'
              placeholder={claim.field}
              maxLength={60}
              required
            />
          </form>
          <a href={`${APP_ROUTES.START}#start-from-scratch`}>{claim.scratch}</a>
        </>
      )}
    </section>
  );
}

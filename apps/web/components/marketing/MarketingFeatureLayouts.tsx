import { Button, Input } from '@jovie/ui';
import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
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
      <Heading id={headingId}>{title}</Heading>
      <p>{support}</p>
    </div>
  );
}

export function MarketingFeatureWide({
  children,
  owner,
  penSection,
  section = 'feature-layout',
  ...words
}: Words & {
  readonly children: ReactNode;
  readonly owner: string;
  readonly penSection?: string;
  readonly section?:
    | 'capture'
    | 'feature-layout'
    | 'product-gallery'
    | 'feature-split';
}) {
  return (
    <section
      aria-labelledby={words.headingId}
      data-pen-section={penSection}
      data-accent='ion'
      data-marketing-owner={owner}
      data-marketing-variant={
        section === 'product-gallery'
          ? 'release-rail'
          : section === 'feature-split'
            ? 'phone-right'
            : section === 'capture'
              ? 'product-demo'
              : undefined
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

export function MarketingArtistClose({
  penSection,
}: Readonly<{ penSection?: string }>) {
  const { claim } = HOMEPAGE_EDITORIAL_COPY;
  return (
    <section
      id='request-invite'
      data-pen-section={penSection}
      aria-labelledby='artist-close-title'
      className='story-close'
      data-testid='marketing-section-cta'
      data-marketing-owner='apps/web/components/marketing/MarketingFeatureLayouts.tsx'
      data-marketing-variant='final-single-claim'
      data-accent='ion'
    >
      <MarketingWords
        headingId='artist-close-title'
        title={claim.headline}
        support={claim.subhead}
      />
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
    </section>
  );
}

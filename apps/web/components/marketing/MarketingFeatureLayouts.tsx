import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { APP_ROUTES } from '@/constants/routes';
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
  section = 'feature-layout',
  ...words
}: Words & {
  readonly children: ReactNode;
  readonly owner: string;
  readonly section?: 'feature-layout' | 'product-gallery' | 'feature-split';
}) {
  return (
    <section
      aria-labelledby={words.headingId}
      data-accent='ion'
      data-marketing-owner={owner}
      data-marketing-variant={
        section === 'product-gallery' ? 'single-stage' : 'wide-under'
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

export function MarketingArtistClose() {
  return (
    <section
      id='request-invite'
      aria-labelledby='artist-close-title'
      className='story-close'
      data-testid='marketing-section-cta'
      data-accent='ion'
    >
      <MarketingWords
        headingId='artist-close-title'
        title='Start with your artist name.'
        support='Find yourself, pick your address and sign in.'
      />
      <form action={APP_ROUTES.START} method='get' aria-label='Artist Search'>
        <button
          type='submit'
          aria-label='Find Artist'
          data-testid='homepage-close-cta'
        >
          <Search aria-hidden size={20} />
        </button>
        <input
          name='artist_name'
          type='search'
          enterKeyHint='search'
          aria-label='Artist Name'
          placeholder='Artist name'
          maxLength={60}
          required
        />
      </form>
      <a href={`${APP_ROUTES.START}#start-from-scratch`}>
        Not on Spotify? Create your profile
      </a>
    </section>
  );
}

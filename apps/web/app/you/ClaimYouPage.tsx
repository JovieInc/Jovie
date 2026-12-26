import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogoLink } from '@/components/atoms/LogoLink';
import { LEGAL_ENTITY_NAME } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { HomepageQueryProvider } from '../(home)/HomepageQueryProvider';
import {
  ClaimArtistSearch,
  ClaimArtistSearchPageProvider,
} from '../claim/ClaimArtistSearch';
import { CLAIM_YOU_COPY as copy } from './claim-you-copy';
import './claim-you.css';

function ClaimYouSearch() {
  return (
    <HomepageQueryProvider>
      <ClaimArtistSearchPageProvider>
        <ClaimArtistSearch />
      </ClaimArtistSearchPageProvider>
    </HomepageQueryProvider>
  );
}

function StoryWords({
  heading,
  body,
  hero = false,
  children,
}: Readonly<{
  heading: string;
  body: string;
  hero?: boolean;
  children?: ReactNode;
}>) {
  const Title = hero ? 'h1' : 'h2';
  return (
    <div className='claim-you-copy'>
      <Title>{heading}</Title>
      <p>{body}</p>
      {children}
    </div>
  );
}

function StoryPhone({ shot, alt }: Readonly<{ shot: string; alt: string }>) {
  return (
    <div className='claim-you-phone'>
      {shot === 'updates' ? (
        <Image
          src='/img/claim-page/profile.webp'
          width={780}
          height={1688}
          alt=''
          sizes='390px'
        />
      ) : null}
      <Image
        src={`/img/claim-page/${shot}.webp`}
        width={780}
        height={1688}
        alt={alt}
        priority={shot === 'profile'}
        sizes='390px'
      />
    </div>
  );
}

function StoryClose({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section className='claim-you-close'>
      <StoryWords {...copy.close}>{children}</StoryWords>
      <footer className='claim-you-legal'>
        <p>
          © {new Date().getFullYear()} {LEGAL_ENTITY_NAME}
        </p>
        <Link href={APP_ROUTES.LEGAL_PRIVACY}>{copy.privacy}</Link>
        <Link href={APP_ROUTES.LEGAL_TERMS}>{copy.terms}</Link>
      </footer>
    </section>
  );
}

export function ClaimYouPage() {
  const audience = getProductShot('notifications-audience');
  return (
    <main
      data-public-page-shell
      className='claim-you-page'
      data-testid='claim-you-page'
    >
      <header className='claim-you-header'>
        <LogoLink logoSize='sm' />
        <Link href={APP_ROUTES.SIGNIN} data-testid='claim-you-login'>
          {copy.login}
        </Link>
      </header>
      <section className='claim-you-hero'>
        <StoryWords {...copy.hero} hero>
          <ClaimYouSearch />
          <small>{copy.hero.note}</small>
        </StoryWords>
        <StoryPhone
          shot='profile'
          alt='Ivo Lindqvist’s public profile featuring Night Ferry.'
        />
      </section>
      <section className='claim-you-release'>
        <StoryWords {...copy.release} />
        <div className='claim-you-wheel'>
          <StoryPhone shot='glass-coast' alt='Glass Coast by Ivo Lindqvist' />
          <StoryPhone
            shot='night-ferry'
            alt='Choose a music service to listen to Night Ferry by Ivo Lindqvist.'
          />
          <StoryPhone
            shot='paper-satellites'
            alt='Paper Satellites by Ivo Lindqvist'
          />
        </div>
      </section>
      <section className='claim-you-signup'>
        <StoryWords {...copy.signup} />
        <div className='claim-you-audience'>
          <Image
            src={audience.webp}
            width={audience.width}
            height={audience.height}
            alt={audience.alt}
            sizes='(max-width: 767px) 1px, 1248px'
          />
          <StoryPhone
            shot='updates'
            alt='Get Updates on Ivo Lindqvist’s profile.'
          />
        </div>
      </section>
      <StoryClose>
        <ClaimYouSearch />
      </StoryClose>
    </main>
  );
}

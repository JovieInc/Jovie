import Link from 'next/link';
import { LogoLink } from '@/components/atoms/LogoLink';
import {
  type HomepageRealCaptureId,
  RealCapture,
} from '@/components/homepage/v3/RealCapture';
import {
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { LEGAL_ENTITY_NAME } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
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

function ClaimCapture({ shot }: Readonly<{ shot: HomepageRealCaptureId }>) {
  return (
    <MarketingPhoneFrame className='claim-you-phone'>
      <RealCapture capture={shot} priority={shot === 'profile'} sizes='390px' />
    </MarketingPhoneFrame>
  );
}

export function ClaimYouPage() {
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
        <MarketingWords headingId='claim-hero-title' {...copy.hero} hero />
        <ClaimYouSearch />
        <small>{copy.hero.note}</small>

        <ClaimCapture shot='profile' />
      </section>
      <section className='claim-you-release'>
        <MarketingWords headingId='claim-release-title' {...copy.release} />
        <div className='claim-you-wheel'>
          <ClaimCapture shot='glassCoast' />
          <ClaimCapture shot='releasePage' />
          <ClaimCapture shot='paperSatellites' />
        </div>
      </section>
      <section className='claim-you-signup'>
        <MarketingWords headingId='claim-signup-title' {...copy.signup} />
        <div className='claim-you-audience'>
          <RealCapture
            capture='audience'
            sizes='(max-width: 767px) 1px, 1248px'
          />
          <ClaimCapture shot='signup' />
        </div>
      </section>
      <section
        className='story-close claim-you-close'
        aria-labelledby='claim-close-title'
      >
        <MarketingWords headingId='claim-close-title' {...copy.close} />
        <ClaimYouSearch />
        <footer className='claim-you-legal'>
          <p>
            © {new Date().getFullYear()} {LEGAL_ENTITY_NAME}
          </p>
          <Link href={APP_ROUTES.LEGAL_PRIVACY}>{copy.privacy}</Link>
          <Link href={APP_ROUTES.LEGAL_TERMS}>{copy.terms}</Link>
        </footer>
      </section>
    </main>
  );
}

import Image from 'next/image';
import Link from 'next/link';
import { LogoLink } from '@/components/atoms/LogoLink';
import { MarketingPhoneImage } from '@/components/marketing/MarketingPhoneImage';
import '@/components/marketing/MarketingRoundedFrame.css';
import { LEGAL_ENTITY_NAME } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { HomepageQueryProvider } from '../(home)/HomepageQueryProvider';
import {
  ClaimArtistSearch,
  ClaimArtistSearchPageProvider,
} from '../claim/ClaimArtistSearch';
import {
  CLAIM_YOU_BACKDROPS,
  CLAIM_YOU_COPY,
  CLAIM_YOU_SCREENSHOTS,
} from './claim-you-copy';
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

function ClaimYouBackdrop({ src }: Readonly<{ src: string }>) {
  return (
    <div className='claim-you-backdrop' aria-hidden='true'>
      <Image src={src} alt='' fill sizes='100vw' priority />
    </div>
  );
}

function ClaimYouGlow({ src }: Readonly<{ src: string }>) {
  return (
    <div className='claim-you-glow' aria-hidden='true'>
      <Image src={src} alt='' fill sizes='(min-width: 768px) 56rem, 140vw' />
    </div>
  );
}

export function ClaimYouPage() {
  return (
    <div className='claim-you-page' data-testid='claim-you-page'>
      <header className='claim-you-header'>
        <LogoLink logoSize='sm' />
        <Link
          href={APP_ROUTES.SIGNIN}
          className='claim-you-login press'
          data-testid='claim-you-login'
        >
          {CLAIM_YOU_COPY.login}
        </Link>
      </header>

      <div className='claim-you-scroll'>
        <section
          className='claim-you-screen claim-you-screen-hero'
          data-testid='claim-you-screen-hero'
        >
          <ClaimYouBackdrop src={CLAIM_YOU_BACKDROPS.hero} />
          <div className='claim-you-screen-inner'>
            <div className='claim-you-copy'>
              <h1 className='claim-you-heading claim-you-heading-hero text-balance'>
                {CLAIM_YOU_COPY.hero.heading}
              </h1>
              <p className='claim-you-body'>
                <span className='claim-you-body-phone'>
                  {CLAIM_YOU_COPY.hero.bodyPhone}
                </span>
                <span className='claim-you-body-desktop'>
                  {CLAIM_YOU_COPY.hero.body}
                </span>
              </p>
              <ClaimYouSearch />
            </div>
            <div className='claim-you-product'>
              <MarketingPhoneImage
                scenarioId={CLAIM_YOU_SCREENSHOTS.profile}
                altOverride='The public phone profile for Ivo Lindqvist, with Night Ferry featured.'
                sizes='(min-width: 768px) 352px, 80vw'
                priority
              />
            </div>
          </div>
        </section>

        <section
          className='claim-you-screen claim-you-screen-split claim-you-screen-signup'
          data-testid='claim-you-screen-signup'
        >
          <ClaimYouGlow src={CLAIM_YOU_BACKDROPS.signup} />
          <div className='claim-you-screen-inner'>
            <div className='claim-you-copy'>
              <h2 className='claim-you-heading claim-you-heading-mid text-balance'>
                {CLAIM_YOU_COPY.signup.heading}
              </h2>
              <p className='claim-you-body text-pretty'>
                {CLAIM_YOU_COPY.signup.body}
              </p>
            </div>
            <div className='claim-you-product claim-you-product-signup'>
              <MarketingPhoneImage
                scenarioId={CLAIM_YOU_SCREENSHOTS.signup}
                altOverride='The Get updates sheet on a Jovie profile.'
                sizes='(min-width: 768px) 480px, 100vw'
              />
            </div>
          </div>
        </section>

        <section
          className='claim-you-screen claim-you-screen-split claim-you-screen-release'
          data-testid='claim-you-screen-release'
        >
          <ClaimYouGlow src={CLAIM_YOU_BACKDROPS.release} />
          <div className='claim-you-screen-inner'>
            <div className='claim-you-copy'>
              <h2 className='claim-you-heading claim-you-heading-release text-balance'>
                <span className='claim-you-heading-line'>
                  Every release gets
                </span>{' '}
                <span className='claim-you-heading-line'>its own link.</span>
              </h2>
              <p className='claim-you-body text-pretty'>
                {CLAIM_YOU_COPY.release.body}
              </p>
            </div>
            <div className='claim-you-product claim-you-product-release'>
              <div className='claim-you-release-crop'>
                <MarketingPhoneImage
                  scenarioId={CLAIM_YOU_SCREENSHOTS.release}
                  altOverride='The Night Ferry release page, with one Listen action.'
                  sizes='(min-width: 768px) 372px, 300px'
                />
              </div>
            </div>
          </div>
        </section>

        <section
          className='claim-you-screen claim-you-close'
          data-testid='claim-you-screen-close'
        >
          <ClaimYouBackdrop src={CLAIM_YOU_BACKDROPS.close} />
          <div className='claim-you-screen-inner'>
            <div className='claim-you-copy'>
              <h2 className='claim-you-heading claim-you-heading-close text-balance'>
                {CLAIM_YOU_COPY.close.heading}
              </h2>
              <p className='claim-you-body'>{CLAIM_YOU_COPY.close.body}</p>
              <ClaimYouSearch />
            </div>
          </div>
          <footer className='claim-you-legal'>
            <p className='claim-you-copyright'>
              © {new Date().getFullYear()} {LEGAL_ENTITY_NAME}
            </p>
            <div className='claim-you-legal-links'>
              <Link href={APP_ROUTES.LEGAL_PRIVACY} className='press'>
                {CLAIM_YOU_COPY.privacy}
              </Link>
              <Link href={APP_ROUTES.LEGAL_TERMS} className='press'>
                {CLAIM_YOU_COPY.terms}
              </Link>
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}

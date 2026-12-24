// @coverage-via apps/web/tests/unit/marketing/component-registry.test.ts
import { MarketingPageShell } from '@/components/marketing';
import type { ArtistNotificationsLandingCopy } from '@/data/artistNotificationsCopy';
import { ARTIST_NOTIFICATIONS_SECTION_TEST_IDS } from '@/data/artistNotificationsPageOrder';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import type { LogoPlacement } from '@/data/product-truth/logo-permissions';
import { HomeTrustSection } from '@/features/home/HomeTrustSection';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ArtistProfileFaq } from '../artist-profile/ArtistProfileFaq';
import { ArtistProfileFinalCta } from '../artist-profile/ArtistProfileFinalCta';
import { MobileWebScreen } from '../device/DeviceScreen';
import { ArtistNotificationsHero } from './ArtistNotificationsHero';
import { ArtistNotificationsPicture } from './ArtistNotificationsPicture';
import { ArtistNotificationsProofSection } from './ArtistNotificationsProofSection';
import { ArtistNotificationsReleaseEmail } from './ArtistNotificationsReleaseEmail';

const TRUST_PLACEMENT: LogoPlacement = { page: '/artist-notifications' };
const PHONE_SIZES = '(min-width: 480px) 390px, 90vw';

interface ArtistNotificationsLandingProps {
  readonly copy: ArtistNotificationsLandingCopy;
}

export function ArtistNotificationsLanding({
  copy,
}: Readonly<ArtistNotificationsLandingProps>) {
  return (
    <MarketingPageShell
      className='artist-notifications-landing'
      penContractId={MARKETING_PEN_CONTRACT_IDS.recipe.feature}
    >
      <div className='overflow-hidden bg-base text-primary-token'>
        <div data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.hero}>
          <ArtistNotificationsHero hero={copy.hero} />
        </div>

        <div data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.trust}>
          {/* Renders only logos with a permission for this page (JOV-7795). */}
          <HomeTrustSection placement={TRUST_PLACEMENT} />
        </div>

        <div data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.capture}>
          <ArtistNotificationsProofSection
            headline={copy.capture.headline}
            body={copy.capture.subhead}
            sectionId='capture'
            sectionVariant='product-demo'
            sectionOccurrence='audience-list'
            penContractId={MARKETING_PEN_CONTRACT_IDS.section.capture}
          >
            <div className='an-audience'>
              <ArtistNotificationsPicture
                shot={getProductShot('notifications-audience')}
                sizes='(min-width: 1024px) 912px, (min-width: 768px) 90vw, 576px'
                className='an-audience__img'
              />
            </div>
          </ArtistNotificationsProofSection>
        </div>

        <div
          id='how-it-works'
          data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.reactivation}
        >
          <ArtistNotificationsProofSection
            headline={copy.reactivation.headline}
            body={copy.reactivation.subhead}
            sectionId='feature-split'
            sectionVariant='editorial'
            sectionOccurrence='release-email'
          >
            <ArtistNotificationsReleaseEmail />
          </ArtistNotificationsProofSection>
        </div>

        <div data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.benefits}>
          <ArtistNotificationsProofSection
            headline={copy.benefits.headline}
            body={copy.benefits.body}
            sectionId='feature-split'
            sectionVariant='editorial'
            sectionOccurrence='release-page'
          >
            <MobileWebScreen className='an-phone'>
              <ArtistNotificationsPicture
                shot={getProductShot('notifications-release-page')}
                sizes={PHONE_SIZES}
                className='an-phone__img'
              />
            </MobileWebScreen>
          </ArtistNotificationsProofSection>
        </div>

        <div data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.specWall}>
          <ArtistNotificationsProofSection
            headline={copy.specWall.headline}
            body={copy.specWall.subhead}
            sectionId='feature-split'
            sectionVariant='editorial'
            sectionOccurrence='profile-home'
          >
            <MobileWebScreen className='an-phone'>
              <ArtistNotificationsPicture
                shot={getProductShot('notifications-profile-home')}
                sizes={PHONE_SIZES}
                className='an-phone__img'
              />
            </MobileWebScreen>
          </ArtistNotificationsProofSection>
        </div>

        <div data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.faq}>
          <ArtistProfileFaq faq={copy.faq} />
        </div>

        <div data-testid={ARTIST_NOTIFICATIONS_SECTION_TEST_IDS.finalCta}>
          <ArtistProfileFinalCta
            finalCta={copy.finalCta}
            ctaHref={copy.finalCta.ctaHref}
          />
        </div>
      </div>
    </MarketingPageShell>
  );
}

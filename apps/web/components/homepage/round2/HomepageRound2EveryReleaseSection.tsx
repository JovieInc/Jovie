// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_RELEASE_PHONES } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2ProductSection } from './HomepageRound2ProductSection';

export function HomepageRound2EveryReleaseSection() {
  return (
    <HomepageRound2ProductSection
      copy={HOMEPAGE_ROUND2_COPY.everyRelease}
      visualClassName='homepage-r2-release-rail'
      visualTestId='homepage-round2-every-release-visual'
    >
      {HOMEPAGE_ROUND2_RELEASE_PHONES.map((phone, index) => (
        <div
          className='homepage-r2-release-rail__item'
          data-index={index}
          key={phone.scenarioId}
        >
          <HomepageRound2CroppedShot
            alt={phone.alt}
            device='phone'
            fadeBottom
            scenarioId={phone.scenarioId}
            sizes='(max-width: 767px) 44vw, (min-width: 900px) 11rem, 18vw'
          />
        </div>
      ))}
    </HomepageRound2ProductSection>
  );
}

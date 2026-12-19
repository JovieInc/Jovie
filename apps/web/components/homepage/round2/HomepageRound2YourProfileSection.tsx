// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_PROFILE_MODULES } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2ProductSection } from './HomepageRound2ProductSection';

export function HomepageRound2YourProfileSection() {
  return (
    <HomepageRound2ProductSection
      copy={HOMEPAGE_ROUND2_COPY.yourProfile}
      visualClassName='homepage-r2-profile-rail'
      visualTestId='homepage-round2-your-profile-visual'
    >
      {HOMEPAGE_ROUND2_PROFILE_MODULES.map(module => (
        <figure
          className='homepage-r2-profile-rail__item'
          key={module.scenarioId}
        >
          <HomepageRound2CroppedShot
            alt={module.alt}
            crop={'crop' in module ? module.crop : undefined}
            device='phone'
            scenarioId={module.scenarioId}
            sizes='(max-width: 767px) 44vw, (min-width: 900px) 12rem, 18vw'
          />
          {module.caption ? (
            <figcaption className='homepage-r2-profile-rail__caption'>
              {module.caption}
            </figcaption>
          ) : null}
        </figure>
      ))}
    </HomepageRound2ProductSection>
  );
}

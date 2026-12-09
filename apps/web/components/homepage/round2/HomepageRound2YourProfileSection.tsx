// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_PROFILE_MODULES } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import { HomepageRound2SectionShell } from './HomepageRound2SectionShell';

const copy = HOMEPAGE_ROUND2_COPY.yourProfile;

export function HomepageRound2YourProfileSection() {
  const headingId = `homepage-round2-${copy.id}-heading`;
  return (
    <HomepageRound2SectionShell anchorId={copy.id}>
      <div className='homepage-r2-section__copy'>
        <HomepageRound2Headline id={headingId} text={copy.headline} />
        <p className='homepage-r2-section__body'>{copy.body}</p>
      </div>
      <div
        className='homepage-r2-profile-rail'
        data-testid='homepage-round2-your-profile-visual'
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
      </div>
    </HomepageRound2SectionShell>
  );
}

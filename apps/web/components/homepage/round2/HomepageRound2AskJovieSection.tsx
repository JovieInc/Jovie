// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_ASK_JOVIE } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2ProductSection } from './HomepageRound2ProductSection';

const media = HOMEPAGE_ROUND2_ASK_JOVIE;

export function HomepageRound2AskJovieSection() {
  return (
    <HomepageRound2ProductSection
      align='center'
      copy={HOMEPAGE_ROUND2_COPY.askJovie}
      visualClassName='homepage-r2-ask-shot'
      visualTestId='homepage-round2-ask-jovie-visual'
    >
      <HomepageRound2CroppedShot
        alt={media.alt}
        crop={media.crop}
        device='desktop'
        fadeBottom
        scenarioId={media.scenarioId}
        sizes='(max-width: 767px) 92vw, 100vw'
      />
    </HomepageRound2ProductSection>
  );
}

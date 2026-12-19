// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_EVERY_ASSET } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2ProductSection } from './HomepageRound2ProductSection';

const media = HOMEPAGE_ROUND2_EVERY_ASSET;

export function HomepageRound2EveryAssetSection() {
  return (
    <HomepageRound2ProductSection
      copy={HOMEPAGE_ROUND2_COPY.everyAsset}
      visualClassName='homepage-r2-asset-shot'
      visualTestId='homepage-round2-every-asset-visual'
    >
      <HomepageRound2CroppedShot
        alt={media.alt}
        crop={media.crop}
        device='desktop'
        scenarioId={media.scenarioId}
        sizes='(max-width: 767px) 160vw, min(79.5rem, 100vw)'
      />
    </HomepageRound2ProductSection>
  );
}

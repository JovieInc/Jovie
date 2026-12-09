// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_EVERY_ASSET } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import { HomepageRound2SectionFrame } from './HomepageRound2SectionFrame';

const copy = HOMEPAGE_ROUND2_COPY.everyAsset;
const media = HOMEPAGE_ROUND2_EVERY_ASSET;

export function HomepageRound2EveryAssetSection() {
  const headingId = `homepage-round2-${copy.id}-heading`;
  return (
    <HomepageRound2SectionFrame anchorId={copy.id}>
      <div className='homepage-r2-section__copy'>
        <HomepageRound2Headline id={headingId} text={copy.headline} />
        <p className='homepage-r2-section__body'>{copy.body}</p>
      </div>
      <div
        className='homepage-r2-asset-shot'
        data-testid='homepage-round2-every-asset-visual'
      >
        <HomepageRound2CroppedShot
          alt={media.alt}
          crop={media.crop}
          device='desktop'
          scenarioId={media.scenarioId}
          sizes='(max-width: 767px) 160vw, min(79.5rem, 100vw)'
        />
      </div>
    </HomepageRound2SectionFrame>
  );
}

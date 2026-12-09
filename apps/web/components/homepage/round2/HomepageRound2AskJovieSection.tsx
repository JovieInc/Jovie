// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_ASK_JOVIE } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import { HomepageRound2SectionShell } from './HomepageRound2SectionShell';

const copy = HOMEPAGE_ROUND2_COPY.askJovie;
const media = HOMEPAGE_ROUND2_ASK_JOVIE;

export function HomepageRound2AskJovieSection() {
  const headingId = `homepage-round2-${copy.id}-heading`;
  return (
    <HomepageRound2SectionShell align='center' anchorId={copy.id}>
      <div className='homepage-r2-section__copy homepage-r2-section__copy--center'>
        <HomepageRound2Headline id={headingId} text={copy.headline} />
        <p className='homepage-r2-section__body'>{copy.body}</p>
      </div>
      <div
        className='homepage-r2-ask-shot'
        data-testid='homepage-round2-ask-jovie-visual'
      >
        <HomepageRound2CroppedShot
          alt={media.alt}
          crop={media.crop}
          device='desktop'
          fadeBottom
          scenarioId={media.scenarioId}
          sizes='(max-width: 767px) 92vw, 100vw'
        />
      </div>
    </HomepageRound2SectionShell>
  );
}

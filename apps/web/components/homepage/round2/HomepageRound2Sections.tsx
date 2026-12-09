import './homepage-round2.css';
import { HomepageRound2AskJovieSection } from './HomepageRound2AskJovieSection';
import { HomepageRound2ClaimSection } from './HomepageRound2ClaimSection';
import { HomepageRound2EveryAssetSection } from './HomepageRound2EveryAssetSection';
import { HomepageRound2EveryReleaseSection } from './HomepageRound2EveryReleaseSection';
import { HomepageRound2YourProfileSection } from './HomepageRound2YourProfileSection';

/**
 * Standalone stack of homepage round-2 sections (JOV-17142). Mount on internal
 * preview routes only until JOV-17143 wires `/`.
 */
export function HomepageRound2Sections() {
  return (
    <div className='homepage-r2-stack' data-testid='homepage-round2-sections'>
      <HomepageRound2EveryReleaseSection />
      <HomepageRound2EveryAssetSection />
      <HomepageRound2AskJovieSection />
      <HomepageRound2YourProfileSection />
      <HomepageRound2ClaimSection />
    </div>
  );
}

export {
  HomepageRound2AskJovieSection,
  HomepageRound2ClaimSection,
  HomepageRound2EveryAssetSection,
  HomepageRound2EveryReleaseSection,
  HomepageRound2YourProfileSection,
};

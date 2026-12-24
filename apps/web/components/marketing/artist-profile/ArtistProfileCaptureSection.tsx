// @coverage-via apps/web/tests/unit/marketing/component-registry.test.ts
import type {
  ArtistProfileCaptureVisualCopy,
  ArtistProfileLandingCopy,
} from '@/data/artistProfileCopy';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { MarketingPhoneImage } from '../MarketingPhoneImage';
import { ArtistProfileProductStage } from './ArtistProfileProductStage';
import { ArtistProfileSectionHeader } from './ArtistProfileSectionHeader';
import { ArtistProfileSectionShell } from './ArtistProfileSectionShell';
import './ArtistProfileCaptureSection.css';

interface ArtistProfileCaptureSectionProps {
  readonly id?: string;
  readonly capture:
    | ArtistProfileCaptureVisualCopy
    | ArtistProfileLandingCopy['capture'];
  /** `stage` sets the words over the sign-up sheet alone. */
  readonly layout?: 'split' | 'stage';
}

/**
 * The fan opt-in as it ships: a screenshot-catalog capture of the subscribe
 * sheet on a real profile (route, viewport and commit recorded in the catalog
 * manifest), not an opt-in card drawn in JSX.
 */
export const ARTIST_PROFILE_CAPTURE_SCENARIO_ID =
  'profile-state-capture-mobile';
const CAPTURE_ALT =
  'The Get updates sheet on a Jovie profile: an email field, Submit, Switch to SMS and Not now.';

function CaptureProof({ className }: Readonly<{ className?: string }>) {
  return (
    <MarketingPhoneImage
      scenarioId={ARTIST_PROFILE_CAPTURE_SCENARIO_ID}
      altOverride={CAPTURE_ALT}
      sizes='(min-width: 1024px) 358px, 80vw'
      className={className}
    />
  );
}

function isEditorialCapture(
  capture: ArtistProfileCaptureSectionProps['capture']
): capture is ArtistProfileLandingCopy['capture'] {
  return 'journey' in capture;
}

export function ArtistProfileCaptureSection({
  id,
  capture,
  layout = 'split',
}: Readonly<ArtistProfileCaptureSectionProps>) {
  if (layout === 'stage') {
    return (
      <ArtistProfileSectionShell
        sectionId='capture'
        sectionVariant='stacked-demo'
        sectionOwner='apps/web/components/marketing/artist-profile/ArtistProfileCaptureSection.tsx'
        sectionOccurrence='fan-capture'
        id={id}
        penContractId={MARKETING_PEN_CONTRACT_IDS.section.capture}
      >
        <ArtistProfileSectionHeader
          align='left'
          headline={capture.headline}
          body={capture.body}
        />
        <ArtistProfileProductStage
          size='sheet'
          scenarioId='demo-artist-profile-signup-mobile'
          alt={CAPTURE_ALT}
          testId='artist-profile-capture-demo'
        />
      </ArtistProfileSectionShell>
    );
  }

  if (!isEditorialCapture(capture)) {
    return (
      <ArtistProfileSectionShell
        sectionId='capture'
        sectionVariant='product-demo'
        sectionOwner='apps/web/components/marketing/artist-profile/ArtistProfileCaptureSection.tsx'
        sectionOccurrence='fan-capture'
        className='ap-capture-section--visual'
        id={id}
        penContractId={MARKETING_PEN_CONTRACT_IDS.section.capture}
      >
        <div>
          <ArtistProfileSectionHeader
            align='center'
            headline={capture.headline}
            body={capture.subhead}
            className='max-w-184'
            bodyClassName='mx-auto max-w-136'
          />

          <div className='mt-10 flex justify-center'>
            <CaptureProof className='ap-capture-loop__shot' />
          </div>
        </div>
      </ArtistProfileSectionShell>
    );
  }

  return (
    <ArtistProfileSectionShell
      sectionId='capture'
      sectionVariant='product-demo'
      sectionOwner='apps/web/components/marketing/artist-profile/ArtistProfileCaptureSection.tsx'
      sectionOccurrence='fan-capture'
      className='ap-capture-loop bg-surface-0'
      id={id}
      penContractId={MARKETING_PEN_CONTRACT_IDS.section.capture}
    >
      <div className='ap-capture-loop__layout mx-auto grid max-w-public-content items-center gap-12 lg:grid-cols-[minmax(0,0.58fr)_minmax(34rem,1.42fr)] lg:gap-16'>
        <div className='ap-capture-loop__copy'>
          <ArtistProfileSectionHeader
            align='left'
            headline={capture.headline}
            body={capture.body}
            className='max-w-xl'
            bodyClassName='max-w-lg'
          />
        </div>

        <figure
          className='ap-capture-loop__visual relative'
          data-testid='artist-profile-capture-demo'
        >
          <div className='ap-capture-loop__proof'>
            <CaptureProof className='ap-capture-loop__shot' />
          </div>
        </figure>
      </div>
    </ArtistProfileSectionShell>
  );
}

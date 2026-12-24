import { MarketingPhoneImage } from '../MarketingPhoneImage';
import './ArtistProfileProductStage.css';

interface ArtistProfileProductStageProps {
  readonly scenarioId: string;
  readonly alt: string;
  /** The same moment captured from the phone layout, shown below 48rem. */
  readonly phone?: { readonly scenarioId: string; readonly alt: string };
  /** Largest width: a phone sheet, a setup field, or a full page. */
  readonly size: 'sheet' | 'field' | 'wide';
  /** The page's single accent light. */
  readonly light?: boolean;
  readonly testId?: string;
}

const SIZES = {
  sheet: '(min-width: 768px) 358px, 92vw',
  field: '(min-width: 768px) 672px, 92vw',
  wide: '(min-width: 1280px) 1194px, 92vw',
} as const;

/** The one picture that proves a section, under its centred heading. */
export function ArtistProfileProductStage({
  scenarioId,
  alt,
  phone,
  size,
  light = false,
  testId,
}: Readonly<ArtistProfileProductStageProps>) {
  return (
    <figure
      className='ap-stage'
      data-size={size}
      data-light={light}
      data-testid={testId}
    >
      <div className={size === 'sheet' ? undefined : 'ap-stage__surface'}>
        <MarketingPhoneImage
          scenarioId={scenarioId}
          altOverride={alt}
          sizes={SIZES[size]}
          className={phone ? 'ap-stage__wide-picture' : 'ap-stage__picture'}
        />
        {phone ? (
          <MarketingPhoneImage
            scenarioId={phone.scenarioId}
            altOverride={phone.alt}
            sizes='92vw'
            className='ap-stage__phone-picture'
          />
        ) : null}
      </div>
    </figure>
  );
}

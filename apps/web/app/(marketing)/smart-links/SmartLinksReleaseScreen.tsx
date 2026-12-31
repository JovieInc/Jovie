import { DspServiceIconUse } from '@/components/atoms/DspServiceIcon';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import { SMART_LINKS_PAGE_COPY } from '@/data/marketing/smartLinksPageCopy';
import { CompactCountdown } from '@/features/release/CompactCountdown';
import {
  SMART_LINKS_SERVICES,
  SMART_LINKS_UPCOMING_TIME_LEFT,
  type SmartLinksServiceId,
  serviceName,
} from './smartLinksDemoReleases';

type ServiceId = SmartLinksServiceId;

/**
 * One release page as a fan sees it, drawn small inside a section proof and
 * rendered on the server: the cover, the title, then the release page's own
 * countdown before release day, or its Listen button and the next service
 * after it. A picture of the page (hidden from assistive tech, never
 * focusable); the words around it say what it shows.
 */
export function SmartLinksReleaseScreen({
  title,
  art,
  phase,
  serviceId = 'spotify',
}: Readonly<{
  title: string;
  art: string;
  phase: 'countdown' | 'out';
  serviceId?: ServiceId;
}>) {
  const next =
    SMART_LINKS_SERVICES.find(service => service.id !== serviceId)?.id ??
    'spotify';
  return (
    <div className='smart-links-screen' aria-hidden='true'>
      <div className='smart-links-screen__page'>
        <div className='smart-links-screen__cover'>
          <ImageryStage src={art} alt='' width={272} height={272} unoptimized />
        </div>
        <p className='smart-links-screen__title'>{title}</p>
        <p className='smart-links-screen__byline'>
          {SMART_LINKS_PAGE_COPY.demoArtistName}
        </p>
        {phase === 'countdown' ? (
          <div className='smart-links-screen__countdown'>
            <CompactCountdown timeLeft={SMART_LINKS_UPCOMING_TIME_LEFT} />
          </div>
        ) : (
          <div className='smart-links-screen__actions'>
            <span className='smart-links-screen__listen'>
              <DspServiceIconUse
                provider={serviceId}
                className='size-5 shrink-0'
              />
              {SMART_LINKS_PAGE_COPY.listenLabel}
            </span>
            <span className='smart-links-screen__service'>
              <DspServiceIconUse provider={next} className='size-5 shrink-0' />
              {serviceName(next)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

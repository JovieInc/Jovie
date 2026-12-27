'use client';

import { DspServiceIconUse } from '@/components/atoms/DspServiceIcon';
import { MarketingRoutePlaces } from '@/components/marketing/MarketingFeatureSections';
import { SMART_LINKS_PAGE_COPY } from '@/data/marketing/smartLinksPageCopy';
import { useSmartLinksDial } from './SmartLinksRelease';
import { SMART_LINKS_SERVICES } from './smartLinksServices';

/** The services on the dial; the one it points at takes the accent path. */
export function SmartLinksRoutePlaces() {
  const { selectedId } = useSmartLinksDial();
  return (
    <MarketingRoutePlaces
      label={SMART_LINKS_PAGE_COPY.placesLabel}
      testId='smart-links-route-places'
      places={SMART_LINKS_SERVICES.map(service => ({
        id: service.id,
        label: service.label,
        icon: (
          <DspServiceIconUse
            provider={service.id}
            className='size-5 shrink-0'
          />
        ),
        active: service.id === selectedId,
      }))}
    />
  );
}

'use client';

import { useMemo, useState } from 'react';
import { DSP_LOGO_CONFIG, DspServiceIcon } from '@/components/atoms/DspLogo';
import { MarketingDevice } from '@/components/marketing/device/MarketingDevice';
import {
  ActionDial,
  type ActionDialOption,
} from '@/features/release/ActionDial';
import {
  SMART_LINK_HERO_TITLE_CLASS,
  SmartLinkShell,
} from '@/features/release/SmartLinkShell';
import { SMART_LINKS_DEMO_RELEASES } from './smartLinksDemoReleases';

const SERVICES = [
  { id: 'spotify', label: 'Spotify' },
  { id: 'apple_music', label: 'Apple Music' },
  { id: 'deezer', label: 'Deezer' },
] as const;

export function SmartLinksDemo() {
  const [releaseIndex, setReleaseIndex] = useState(0);
  const [selectedId, setSelectedId] = useState('spotify');
  const [preferredId, setPreferredId] = useState<string | null>(null);
  const release = SMART_LINKS_DEMO_RELEASES[releaseIndex]!;
  const options = useMemo<ActionDialOption[]>(
    () =>
      SERVICES.map(service => {
        const logo = DSP_LOGO_CONFIG[service.id];
        return {
          id: service.id,
          label: service.label,
          href: release.href,
          icon: logo?.iconPath ? (
            <DspServiceIcon provider={service.id} />
          ) : undefined,
        };
      }),
    [release.href]
  );

  return (
    <div
      className='mx-auto flex w-full flex-col items-center gap-5'
      data-testid='smart-links-demo'
    >
      {/* The real Smart Link page, in code, with the real catalog. */}
      <MarketingDevice
        label={`Smart Link for ${release.title} by Tim White`}
        testId='smart-links-device'
      >
        <SmartLinkShell
          embedded
          artworkUrl={release.art}
          artworkAlt={`${release.title} cover art`}
          showMenuButton={false}
          heroMeta={
            <div className='min-w-0'>
              <h3 className={SMART_LINK_HERO_TITLE_CLASS}>{release.title}</h3>
              <p className='mt-1 text-sm leading-5 text-muted-foreground'>
                Tim White
              </p>
            </div>
          }
        >
          <div className='relative z-10 px-5 pt-3'>
            <ActionDial
              options={options}
              selectedId={selectedId}
              preferredId={preferredId}
              onSelect={id => {
                setSelectedId(id);
                setPreferredId(id);
              }}
              actionLabel='Open live Smart Link'
              groupLabel='Try the streaming service dial'
              hint='Pick a service. Your choice carries to the next release.'
            />
          </div>
        </SmartLinkShell>
      </MarketingDevice>
      <button
        type='button'
        onClick={() => setReleaseIndex(index => (index === 0 ? 1 : 0))}
        className='press text-sm font-medium text-primary-token underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
      >
        {releaseIndex === 0
          ? 'See the next release →'
          : 'Back to first release'}
      </button>
    </div>
  );
}

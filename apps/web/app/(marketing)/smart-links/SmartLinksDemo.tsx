'use client';

import Image from 'next/image';
import { useMemo, useState } from 'react';
import { DSP_LOGO_CONFIG, DspServiceIcon } from '@/components/atoms/DspLogo';
import { SMART_LINKS_PAGE_COPY } from '@/data/marketing/smartLinksPageCopy';
import {
  ActionDial,
  type ActionDialOption,
} from '@/features/release/ActionDial';
import { useSmartLinksRelease } from './SmartLinksRelease';

const SERVICES = [
  { id: 'spotify', label: 'Spotify' },
  { id: 'apple_music', label: 'Apple Music' },
  { id: 'deezer', label: 'Deezer' },
] as const;

export function SmartLinksDemo() {
  const { index: releaseIndex, release, toggle } = useSmartLinksRelease();
  const [selectedId, setSelectedId] = useState('spotify');
  const [preferredId, setPreferredId] = useState<string | null>(null);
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
      className='mx-auto w-full max-w-sm p-4 sm:p-6'
      data-testid='smart-links-demo'
    >
      <div className='relative mx-auto aspect-square w-full max-w-62 overflow-hidden rounded-xl bg-surface-2'>
        <Image
          src={release.art}
          alt={`${release.title} cover art`}
          width={248}
          height={248}
          className='size-full object-contain'
        />
      </div>
      <div className='mt-4 text-center'>
        <h3 className='text-lg font-semibold text-primary-token'>
          {release.title}
        </h3>
        <p className='text-sm text-tertiary-token'>
          {SMART_LINKS_PAGE_COPY.demoArtistName}
        </p>
      </div>
      <div className='mt-3'>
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
      <div className='mt-2 flex items-center justify-center border-t border-white/10 pt-4'>
        <button
          type='button'
          onClick={toggle}
          className='text-sm font-medium text-primary-token underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
        >
          {releaseIndex === 0
            ? 'See the next release →'
            : 'Back to first release'}
        </button>
      </div>
    </div>
  );
}

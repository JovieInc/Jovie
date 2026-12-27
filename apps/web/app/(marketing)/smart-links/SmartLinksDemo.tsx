'use client';

import Image from 'next/image';
import { useMemo } from 'react';
import { DspServiceIconUse } from '@/components/atoms/DspServiceIcon';
import { SMART_LINKS_PAGE_COPY } from '@/data/marketing/smartLinksPageCopy';
import {
  ActionDial,
  type ActionDialOption,
} from '@/features/release/ActionDial';
import { SMART_LINKS_RELEASE, useSmartLinksDial } from './SmartLinksRelease';
import { SMART_LINKS_SERVICES } from './smartLinksServices';

export function SmartLinksDemo() {
  const release = SMART_LINKS_RELEASE;
  const { selectedId, preferredId, choose } = useSmartLinksDial();
  const options = useMemo<ActionDialOption[]>(
    () =>
      SMART_LINKS_SERVICES.map(service => ({
        id: service.id,
        label: service.label,
        href: release.href,
        icon: <DspServiceIconUse provider={service.id} />,
      })),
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
          onSelect={choose}
          actionLabel='Open live Smart Link'
          groupLabel='Try the streaming service dial'
          hint='Pick a service. Your choice carries to the next release.'
        />
      </div>
    </div>
  );
}

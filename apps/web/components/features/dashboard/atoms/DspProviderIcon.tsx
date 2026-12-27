'use client';

import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import type { DspProviderId } from '@/lib/dsp-enrichment/types';
import { DSP_PROVIDER_IDS } from '@/lib/dsp-provider-metadata';
import { DSP_REGISTRY } from '@/lib/dsp-registry';
import { cn } from '@/lib/utils';

export interface DspProviderIconProps {
  readonly provider: DspProviderId;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly className?: string;
  readonly showLabel?: boolean;
}

const PROVIDER_LABELS: Record<DspProviderId, string> = DSP_PROVIDER_IDS.reduce(
  (acc, providerId) => {
    const entry = DSP_REGISTRY.find(item => item.key === providerId);
    if (entry) {
      acc[providerId] = entry.name;
    }
    return acc;
  },
  {} as Record<DspProviderId, string>
);

const PROVIDER_COLORS: Record<DspProviderId, string> = DSP_PROVIDER_IDS.reduce(
  (acc, providerId) => {
    const entry = DSP_REGISTRY.find(item => item.key === providerId);
    if (entry) {
      acc[providerId] = entry.color;
    }
    return acc;
  },
  {} as Record<DspProviderId, string>
);

const SIZE_CLASSES = {
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-6 w-6',
};

/**
 * DspProviderIcon - Displays a DSP provider icon with optional label.
 *
 * Every enrichment id renders through ProviderIcon, which resolves the
 * registry glyph. No second icon map.
 */
export function DspProviderIcon({
  provider,
  size = 'md',
  className,
  showLabel = false,
}: DspProviderIconProps) {
  const label = PROVIDER_LABELS[provider];

  return (
    <span
      className={cn('inline-flex items-center gap-1.5', className)}
      title={label}
    >
      <ProviderIcon
        provider={provider}
        className={SIZE_CLASSES[size]}
        aria-label={label}
      />
      {showLabel && (
        <span className='text-app font-caption text-secondary-token'>
          {label}
        </span>
      )}
    </span>
  );
}

export { PROVIDER_COLORS, PROVIDER_LABELS };

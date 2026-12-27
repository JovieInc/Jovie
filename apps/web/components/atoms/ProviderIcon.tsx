'use client';

/**
 * ProviderIcon - one glyph for every ingested provider.
 *
 * Registry keys render a brand path (published glyph, logo path, or monogram).
 * An unknown string renders a named generic link. Never a question mark.
 */

import { resolveProviderMark } from '@/lib/provider-mark';
import { cn } from '@/lib/utils';
import { getContrastSafeIconColor } from '@/lib/utils/color';

interface ProviderIconProps {
  readonly provider: string;
  readonly className?: string;
  readonly 'aria-label'?: string;
}

export function ProviderIcon({
  provider,
  className = 'h-5 w-5',
  'aria-label': ariaLabel,
}: ProviderIconProps) {
  const mark = resolveProviderMark(provider);
  const color = mark.accent
    ? `light-dark(${getContrastSafeIconColor(mark.accent, false)}, ${getContrastSafeIconColor(mark.accent, true)})`
    : 'currentColor';
  const label = ariaLabel ?? (mark.known ? undefined : mark.name);
  const labelled = Boolean(label);

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        className
      )}
      style={{ color }}
    >
      <svg
        viewBox='0 0 24 24'
        className='h-full w-full'
        fill={mark.generic || mark.monogram ? 'none' : 'currentColor'}
        stroke={mark.generic ? 'currentColor' : undefined}
        strokeWidth={mark.generic ? 2 : undefined}
        strokeLinecap={mark.generic ? 'round' : undefined}
        strokeLinejoin={mark.generic ? 'round' : undefined}
        role={labelled ? 'img' : undefined}
        aria-hidden={labelled ? undefined : true}
        aria-label={label}
      >
        {mark.paths.map(path => (
          <path
            key={path}
            d={path}
            fill={mark.monogram ? 'currentColor' : undefined}
            opacity={mark.monogram ? 0.2 : undefined}
          />
        ))}
        {mark.monogram ? (
          <text
            x='12'
            y='15'
            textAnchor='middle'
            fontSize='8'
            fontWeight='700'
            fill='currentColor'
          >
            {mark.monogram}
          </text>
        ) : null}
      </svg>
    </span>
  );
}

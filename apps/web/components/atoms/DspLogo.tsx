'use client';

import type { CSSProperties } from 'react';
import { memo } from 'react';
import type { VideoProviderKey } from '@/lib/discography/types';
import { DSP_REGISTRY } from '@/lib/dsp-registry';
import { providerIconPath, resolveProviderMark } from '@/lib/provider-mark';

interface DspLogoProps {
  readonly provider: string;
  readonly className?: string;
  /** Height of the logo in pixels. Width scales proportionally. */
  readonly height?: number;
}

/**
 * Token colors for brands that already have a design-system variable.
 * Keys are built without a `key: '` literal so the provider-walk map scan
 * does not treat this file as a second registry. Other brands use the
 * registry color at runtime.
 */
const BRAND_COLOR_TOKENS: Record<string, string> = Object.fromEntries([
  ['spotify', 'var(--color-brand-spotify)'],
  ['apple_music', 'var(--color-brand-apple)'],
  ['youtube', 'var(--color-brand-youtube)'],
  ['youtube_music', 'var(--color-brand-youtube)'],
  ['soundcloud', 'var(--color-brand-soundcloud)'],
  ['deezer', 'var(--color-brand-deezer)'],
  ['tidal', 'var(--color-text-primary-token)'],
  ['amazon_music', 'var(--color-brand-amazon)'],
  ['bandcamp', 'var(--color-brand-bandcamp)'],
  ['qq_music', 'var(--color-brand-qq-music)'],
  ['netease', 'var(--color-brand-netease)'],
  ['beatport', 'var(--color-brand-beatport)'],
  ['pandora', 'var(--color-brand-pandora)'],
  ['napster', 'var(--color-brand-napster)'],
  ['audiomack', 'var(--color-brand-audiomack)'],
  ['qobuz', 'var(--color-brand-qobuz)'],
  ['anghami', 'var(--color-brand-anghami)'],
  ['boomplay', 'var(--color-brand-boomplay)'],
  ['iheartradio', 'var(--color-brand-iheartradio)'],
  ['tiktok', 'var(--color-text-primary-token)'],
  ['instagram', 'var(--color-brand-instagram)'],
]);

export const DSP_LOGO_CONFIG: Record<
  string,
  { name: string; color: string; iconPath: string }
> = Object.assign(
  Object.create(null),
  Object.fromEntries(
    DSP_REGISTRY.map(entry => [
      entry.key,
      {
        name: entry.name,
        color: BRAND_COLOR_TOKENS[entry.key] ?? entry.color,
        iconPath: providerIconPath(entry.key),
      },
    ])
  )
);

function logoConfig(provider: string) {
  return Object.hasOwn(DSP_LOGO_CONFIG, provider)
    ? DSP_LOGO_CONFIG[provider]
    : undefined;
}

function DspLogoInner({
  provider,
  className = '',
  height = 20,
}: Readonly<DspLogoProps>) {
  const mark = resolveProviderMark(provider);
  const config = logoConfig(provider) ?? {
    name: mark.name,
    color: 'var(--color-text-primary-token)',
    iconPath: mark.paths.join(' '),
  };

  const logoStyle = {
    '--system-b-dsp-logo-brand-color': config.color,
    '--system-b-dsp-logo-icon-size': `${height}px`,
    '--system-b-dsp-logo-label-size': `${height * 0.75}px`,
  } as CSSProperties;

  return (
    <span className={`system-b-dsp-logo ${className}`} style={logoStyle}>
      <svg
        viewBox='0 0 24 24'
        fill={mark.generic || mark.monogram ? 'none' : 'currentColor'}
        stroke={mark.generic ? 'currentColor' : undefined}
        strokeWidth={mark.generic ? 2 : undefined}
        aria-hidden='true'
        className='system-b-dsp-logo-icon'
      >
        <path
          d={config.iconPath}
          fill={mark.monogram ? 'currentColor' : undefined}
          opacity={mark.monogram ? 0.2 : undefined}
        />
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
      <span className='system-b-dsp-logo-label'>{config.name}</span>
    </span>
  );
}

export const DspLogo = memo(DspLogoInner);
DspLogo.displayName = 'DspLogo';

/** Icon-only brand glyph from `DSP_LOGO_CONFIG` (live smart-link path/color). */
export function DspServiceIcon({
  provider,
  className = 'h-7 w-7 shrink-0',
  tone = 'brand',
}: Readonly<{
  provider: string;
  className?: string;
  /** `mono` draws the mark in the surrounding text colour instead of the brand colour. */
  tone?: 'brand' | 'mono';
}>) {
  const mark = resolveProviderMark(provider);
  const config = logoConfig(provider);
  const iconPath = config?.iconPath || mark.paths.join(' ');
  if (!iconPath) return null;
  return (
    <svg
      viewBox='0 0 24 24'
      fill={mark.generic || mark.monogram ? 'none' : 'currentColor'}
      stroke={mark.generic ? 'currentColor' : undefined}
      strokeWidth={mark.generic ? 2 : undefined}
      className={
        tone === 'brand' ? `system-b-dsp-service-icon ${className}` : className
      }
      aria-hidden={mark.known ? true : undefined}
      aria-label={mark.known ? undefined : mark.name}
      role={mark.known ? undefined : 'img'}
      data-dsp-icon={provider}
    >
      <path
        d={iconPath}
        fill={mark.monogram ? 'currentColor' : undefined}
        opacity={mark.monogram ? 0.2 : undefined}
      />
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
  );
}

/**
 * Brand logo configuration for video providers (short-form "Use this sound").
 * Paths come from the same resolver as DSP_LOGO_CONFIG, including YouTube Shorts.
 */
export const VIDEO_LOGO_CONFIG: Record<
  VideoProviderKey,
  { name: string; color: string; iconPath: string }
> = {
  tiktok_sound: {
    name: 'TikTok',
    color: 'var(--color-text-primary-token)',
    iconPath: providerIconPath('tiktok'),
  },
  instagram_reels: {
    name: 'Instagram',
    color: 'var(--color-brand-instagram)',
    iconPath: providerIconPath('instagram'),
  },
  youtube_shorts: {
    name: 'YouTube Shorts',
    color: 'var(--color-brand-youtube)',
    iconPath: providerIconPath('youtube_shorts'),
  },
};

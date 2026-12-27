import { DSP_REGISTRY } from '@/lib/dsp-registry';
import { providerIconPath, resolveProviderMark } from '@/lib/provider-mark';

/**
 * Server-safe: no hooks, so server-rendered pictures of the release page
 * draw the same glyph as the live smart link without shipping it as a
 * client component.
 */
const REGISTRY_KEYS = new Set<string>(DSP_REGISTRY.map(entry => entry.key));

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
  const iconPath =
    (REGISTRY_KEYS.has(provider) ? providerIconPath(provider) : '') ||
    mark.paths.join(' ');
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

/** The symbol id DspServiceIconSprite writes for a provider. */
export const dspIconSpriteId = (provider: string) => `dsp-icon-${provider}`;

/** A provider glyph drawn from the page's DspServiceIconSprite. */
export function DspServiceIconUse({
  provider,
  className = 'h-7 w-7 shrink-0',
}: Readonly<{ provider: string; className?: string }>) {
  return (
    <svg
      viewBox='0 0 24 24'
      className={`system-b-dsp-service-icon ${className}`}
      aria-hidden='true'
      data-dsp-icon={provider}
    >
      <use href={`#${dspIconSpriteId(provider)}`} />
    </svg>
  );
}

'use client';

import { dspIconSpriteId } from '@/components/atoms/DspServiceIcon';
import { DSP_REGISTRY } from '@/lib/dsp-registry';
import { providerIconPath, resolveProviderMark } from '@/lib/provider-mark';

const REGISTRY_KEYS = new Set<string>(DSP_REGISTRY.map(entry => entry.key));

/**
 * Each provider's glyph once per page, for pages that draw the same glyph
 * many times: every DspServiceIconUse points at it instead of repeating the
 * path. Render it once, anywhere on the page. A client component, so the
 * paths reach the page once as HTML and not again in the RSC payload.
 */
export function DspServiceIconSprite({
  providers,
}: Readonly<{ providers: readonly string[] }>) {
  return (
    <svg aria-hidden='true' width='0' height='0' className='absolute'>
      {providers.map(provider => {
        const mark = resolveProviderMark(provider);
        const iconPath =
          (REGISTRY_KEYS.has(provider) ? providerIconPath(provider) : '') ||
          mark.paths.join(' ');
        return (
          <symbol
            key={provider}
            id={dspIconSpriteId(provider)}
            viewBox='0 0 24 24'
          >
            <path d={iconPath} fill='currentColor' />
          </symbol>
        );
      })}
    </svg>
  );
}

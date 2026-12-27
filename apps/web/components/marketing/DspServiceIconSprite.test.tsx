import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  DspServiceIconUse,
  dspIconSpriteId,
} from '@/components/atoms/DspServiceIcon';
import { providerIconPath } from '@/lib/provider-mark';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DspServiceIconSprite } from './DspServiceIconSprite';

describe('DspServiceIconSprite', () => {
  it('writes each provider glyph once and every use points at it', async () => {
    const { container } = render(
      <>
        <DspServiceIconSprite providers={['spotify', 'apple_music']} />
        <DspServiceIconUse provider='spotify' />
        <DspServiceIconUse provider='spotify' className='size-4' />
      </>
    );

    const symbols = container.querySelectorAll('symbol');
    expect([...symbols].map(symbol => symbol.id)).toEqual([
      dspIconSpriteId('spotify'),
      dspIconSpriteId('apple_music'),
    ]);
    expect(
      container
        .querySelector(`#${dspIconSpriteId('spotify')} path`)
        ?.getAttribute('d')
    ).toBe(providerIconPath('spotify'));

    const uses = container.querySelectorAll('svg[data-dsp-icon="spotify"]');
    expect(uses).toHaveLength(2);
    for (const use of uses) {
      expect(use).toHaveAttribute('aria-hidden', 'true');
      expect(use.querySelector('use')).toHaveAttribute(
        'href',
        `#${dspIconSpriteId('spotify')}`
      );
      expect(use.querySelectorAll('path')).toHaveLength(0);
    }
    expect(uses[1]).toHaveClass('system-b-dsp-service-icon', 'size-4');
    await expectNoA11yViolations(container);
  });

  it('writes an empty hidden svg when no providers are given', async () => {
    const { container } = render(<DspServiceIconSprite providers={[]} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg?.querySelectorAll('symbol')).toHaveLength(0);
    await expectNoA11yViolations(container);
  });
});

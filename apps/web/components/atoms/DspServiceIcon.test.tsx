import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { providerIconPath } from '@/lib/provider-mark';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DspServiceIcon } from './DspServiceIcon';

describe('DspServiceIcon states (axe)', () => {
  it('draws the live smart-link glyph for a known provider', async () => {
    const { container } = render(<DspServiceIcon provider='spotify' />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveClass('system-b-dsp-service-icon');
    expect(svg?.querySelector('path')).toHaveAttribute(
      'd',
      providerIconPath('spotify')
    );
    await expectNoA11yViolations(container);
  });

  it('draws in the text colour without the brand class in mono tone', async () => {
    const { container } = render(
      <DspServiceIcon provider='apple_music' tone='mono' className='size-4' />
    );
    const svg = container.querySelector('svg');
    expect(svg).not.toHaveClass('system-b-dsp-service-icon');
    expect(svg).toHaveClass('size-4');
    await expectNoA11yViolations(container);
  });

  it('names an unmapped provider instead of drawing an empty slot', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <DspServiceIcon provider='unmapped-provider' />
      </div>
    );
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAttribute('aria-label');
    await expectNoA11yViolations(container);
  });
});

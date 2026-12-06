import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MARKETING_DEVICE_GEOMETRY, MarketingDevice } from './MarketingDevice';

const css = readFileSync(
  resolve(process.cwd(), 'components/marketing/device/MarketingDevice.css'),
  'utf8'
);

describe('MarketingDevice', () => {
  it('keeps live app controls reachable inside an interactive device', async () => {
    const { container } = render(
      <MarketingDevice label='Smart Link preview' testId='device'>
        <button type='button'>Open live Smart Link</button>
      </MarketingDevice>
    );

    const device = screen.getByRole('figure', { name: 'Smart Link preview' });
    expect(device).toHaveStyle({ '--marketing-device-w': '320' });
    expect(device).toHaveAttribute('data-crop', 'none');
    expect(
      screen.getByRole('button', { name: 'Open live Smart Link' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('device-content')).not.toHaveAttribute('inert');
    // Status bar hardware is presentation only.
    expect(
      container.querySelector('.marketing-device__status')
    ).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('.marketing-device__falloff')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('exposes a decorative device as one named image with inert content', async () => {
    const { container } = render(
      <MarketingDevice
        decorative
        crop='bottom'
        width={280}
        label='Pay sheet on a Jovie profile'
        testId='device'
      >
        <button type='button'>Pay with Venmo</button>
      </MarketingDevice>
    );

    const device = screen.getByRole('img', {
      name: 'Pay sheet on a Jovie profile',
    });
    expect(device).toHaveAttribute('data-crop', 'bottom');
    expect(device).toHaveStyle({ '--marketing-device-w': '280' });
    expect(screen.getByTestId('device-content')).toHaveAttribute('inert');
    expect(screen.queryByRole('button')).toBeNull();
    expect(
      container.querySelector('.marketing-device__falloff')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('authors the founder geometry at the 400px reference and scales linearly', () => {
    const { referenceWidth: w } = MARKETING_DEVICE_GEOMETRY;
    expect(MARKETING_DEVICE_GEOMETRY.radius).toBe(0.16 * w);
    expect(MARKETING_DEVICE_GEOMETRY.screenInset).toBe(0.0275 * w);
    expect(MARKETING_DEVICE_GEOMETRY.statusBarHeight).toBe(0.13 * w);

    expect(css).toContain('transform: scale(var(--marketing-device-scale));');
    expect(css).toContain('border-radius: 64px;');
    // Concentric screen radius = body radius - inset.
    expect(css).toContain('inset: 11px;');
    expect(css).toContain('border-radius: 53px;');
    expect(css).toContain('box-shadow: 0 40px 120px rgb(0 0 0 / 0.7);');
    // Top edge light 256 x 1 at x 72, and the Pen crop at 580 / 840.
    expect(css).toMatch(/left: 72px;[\s\S]*?width: 256px;\s*height: 1px;/);
    expect(css).toContain('height: calc(var(--marketing-device-w) * 1.45px);');
    expect(css).toContain('transparent 50%, rgb(0 0 0 / 0.66) 100%');
    expect(css).toMatch(
      /rgb\(255 255 255 \/ 0\.42\) 0%,\s*rgb\(255 255 255 \/ 0\.12\) 7%,\s*rgb\(255 255 255 \/ 0\.04\) 30%,\s*rgb\(255 255 255 \/ 0\.02\) 100%/
    );
    // Island 122x36, radius 18, 11 from the top.
    expect(css).toMatch(
      /top: 11px;\s*left: 50%;\s*width: 122px;\s*height: 36px;\s*border-radius: 18px;/
    );
  });

  it('never draws the banned treatments', () => {
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(declarations).not.toMatch(/rotate|perspective|skew|backdrop-filter/);
    expect(declarations).not.toMatch(/side-button|sheen|reflection/i);
  });
});

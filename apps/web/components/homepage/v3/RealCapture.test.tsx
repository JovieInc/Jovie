import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HOMEPAGE_REAL_CAPTURES, RealCapture } from './RealCapture';

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, quality, ...rest } = props;
    void fill;
    void priority;
    void quality;
    return <img alt='' {...rest} />;
  },
}));

describe('RealCapture', () => {
  it('uses the approved phone profile only in the hero', () => {
    const { container, rerender } = render(
      <RealCapture capture='releases' sizes='100vw' decorative priority />
    );
    const source = container.querySelector('picture source');
    expect(source).toHaveAttribute('media', '(max-width: 47.9375rem)');
    expect(source?.getAttribute('srcset')).toContain(
      '/product-screenshots/profile-phone.png'
    );
    expect(container.querySelector('picture img')).toHaveAttribute(
      'src',
      HOMEPAGE_REAL_CAPTURES.releases.src
    );
    rerender(<RealCapture capture='releases' sizes='100vw' decorative />);
    expect(container.querySelector('source')).toBeNull();
  });

  it('keeps chapter captures fully visible inside their frames', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'components/homepage/v3/product-ui.css'),
      'utf8'
    );
    for (const chapter of ['releases', 'profile']) {
      expect(css).toMatch(
        new RegExp(
          `\\.hv3-${chapter} \\.hv3-capture\\.imagery-stage__img[^{}]*\\{[^}]*object-fit: contain;`
        )
      );
    }
  });

  it('lists only real catalog exports, with no face on the profile', () => {
    for (const capture of Object.values(HOMEPAGE_REAL_CAPTURES)) {
      expect(capture.src).toMatch(/\.png(?:\?.*)?$/);
      expect(capture.alt.length).toBeGreaterThan(0);
    }
    expect(HOMEPAGE_REAL_CAPTURES.profile.src).toContain('template-profile');
    expect(HOMEPAGE_REAL_CAPTURES.profile.src).not.toMatch(/tim-white/);
  });

  it('names the capture for assistive tech unless a parent already does', async () => {
    const { container, rerender } = render(<RealCapture capture='profile' />);
    const image = container.querySelector('img');
    expect(image).toHaveAttribute('alt', HOMEPAGE_REAL_CAPTURES.profile.alt);
    expect(image).toHaveAttribute('data-real-capture', 'profile');
    expect(image).toHaveClass('hv3-capture');
    expect(image).not.toHaveAttribute('sizes');
    expect(image).toHaveAttribute('width', '400');
    const { width, height } = HOMEPAGE_REAL_CAPTURES.profile;
    expect(image).toHaveAttribute(
      'height',
      String(Math.round((400 * height) / width))
    );
    await expectNoA11yViolations(container);

    rerender(<RealCapture capture='releasePage' sizes='310px' decorative />);
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });
});

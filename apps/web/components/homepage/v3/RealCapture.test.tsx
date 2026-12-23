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
  it('shows the top of the profile at full width, cropped above the tab bar', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'components/homepage/v3/product-ui.css'),
      'utf8'
    );
    expect(css).toMatch(
      /\.hv3-profile \.hv3-capture\.imagery-stage__img[^{}]*\{[^}]*object-fit: cover;[^}]*object-position: center top;/
    );
  });

  it('lists only real catalog exports, with no face on the profile', () => {
    for (const capture of Object.values(HOMEPAGE_REAL_CAPTURES)) {
      expect(capture.src).toMatch(/\.png(?:\?.*)?$/);
      expect(capture.alt.length).toBeGreaterThan(0);
    }
    expect(HOMEPAGE_REAL_CAPTURES.profile.scenario).toBe(
      'tim-white-profile-live-mobile'
    );
    // One release on both hero screens: The Deep End open in the releases
    // workspace beside its release page. The hero crop (chapters.css
    // .hv3-shot__crop) keeps the sidebar photo and row thumbnails out.
    expect(Object.keys(HOMEPAGE_REAL_CAPTURES).sort()).toEqual([
      'profile',
      'releaseLinks',
      'releasePage',
      'releasesWorkspace',
    ]);
    expect(HOMEPAGE_REAL_CAPTURES.releasesWorkspace.scenario).toBe(
      'dashboard-releases-sidebar-desktop'
    );
    expect(HOMEPAGE_REAL_CAPTURES.releasesWorkspace).toMatchObject({
      width: 2880,
      height: 1800,
    });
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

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
  it('keeps chapter captures fully visible inside their frames', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'components/homepage/v3/product-ui.css'),
      'utf8'
    );
    expect(css).toMatch(
      /\.hv3-profile \.hv3-capture\.imagery-stage__img[^{}]*\{[^}]*object-fit: contain;/
    );
  });

  it('lists only real catalog exports, with no face on the profile', () => {
    for (const capture of Object.values(HOMEPAGE_REAL_CAPTURES)) {
      expect(capture.src).toMatch(/\.png(?:\?.*)?$/);
      expect(capture.alt.length).toBeGreaterThan(0);
    }
    expect(HOMEPAGE_REAL_CAPTURES.profile.src).toContain('template-profile');
    expect(HOMEPAGE_REAL_CAPTURES.profile.src).not.toMatch(/tim-white/);
    // JOV-16563: the releases dashboard carries a photo avatar in its
    // sidebar, so the hero uses the launch-tasks capture instead.
    expect(Object.keys(HOMEPAGE_REAL_CAPTURES).sort()).toEqual([
      'profile',
      'releaseLinks',
      'releasePage',
      'releaseTasks',
    ]);
    expect(HOMEPAGE_REAL_CAPTURES.releaseTasks.scenario).toBe(
      'release-tasks-desktop'
    );
    expect(HOMEPAGE_REAL_CAPTURES.releaseTasks).toMatchObject({
      width: 1624,
      height: 1198,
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

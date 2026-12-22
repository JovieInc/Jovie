import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PreserveSearchRedirect } from './PreserveSearchRedirect';

describe('<PreserveSearchRedirect>', () => {
  const originalLocation = globalThis.location;
  let replaceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    replaceMock = vi.fn();
    Object.defineProperty(globalThis, 'location', {
      value: {
        origin: 'https://jov.ie',
        pathname: '/artist/old-track-slug',
        search: '?utm_source=email&dsp=spotify',
        hash: '',
        replace: replaceMock,
      },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it('renders a stable, non-blank redirect state instead of nothing (JOV-6456)', async () => {
    const { container } = render(
      <PreserveSearchRedirect href='/artist/release-slug/old-track-slug' />
    );

    expect(container).not.toBeEmptyDOMElement();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    await expectNoA11yViolations(container);
  });

  it('redirects to the target href while preserving the current search string', () => {
    render(
      <PreserveSearchRedirect href='/artist/release-slug/old-track-slug' />
    );

    expect(replaceMock).toHaveBeenCalledWith(
      'https://jov.ie/artist/release-slug/old-track-slug?utm_source=email&dsp=spotify'
    );
  });

  it('sends visitors without JavaScript to the same page', () => {
    expect(
      renderToStaticMarkup(
        <PreserveSearchRedirect href='/artist/release-slug/old-track-slug' />
      )
    ).toContain(
      '<noscript><meta http-equiv="refresh" content="0;url=/artist/release-slug/old-track-slug"/></noscript>'
    );
  });

  it('keeps the loading shell when already on the target URL', async () => {
    Object.defineProperty(globalThis, 'location', {
      value: {
        origin: 'https://jov.ie',
        pathname: '/artist/release-slug/old-track-slug',
        search: '?utm_source=email&dsp=spotify',
        hash: '',
        replace: replaceMock,
      },
      writable: true,
      configurable: true,
    });

    const { container } = render(
      <PreserveSearchRedirect href='/artist/release-slug/old-track-slug' />
    );

    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    await expectNoA11yViolations(container);
  });
});

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ArtistNotificationsPicture } from './ArtistNotificationsPicture';

const SHOT = getProductShot('notifications-release-page');

describe('picture loading', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stays lazy while the page loads, then loads without a scroll', () => {
    let runIdle: () => void = () => {};
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      runIdle = callback;
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const readyState = vi
      .spyOn(document, 'readyState', 'get')
      .mockReturnValue('interactive');

    render(<ArtistNotificationsPicture shot={SHOT} sizes='390px' />);
    const image = screen.getByRole('img', { name: SHOT.alt });
    expect(image).toHaveAttribute('loading', 'lazy');

    readyState.mockReturnValue('complete');
    act(() => {
      globalThis.dispatchEvent(new Event('load'));
    });
    expect(image).toHaveAttribute('loading', 'lazy');

    act(() => runIdle());
    expect(image).toHaveAttribute('loading', 'eager');
  });
});

describe('phone capture', () => {
  it('serves the phone capture below 48rem when the shot has one', () => {
    const { container } = render(
      <ArtistNotificationsPicture
        shot={getProductShot('notifications-audience')}
        sizes='1124px'
      />
    );
    expect(container.querySelector('source')?.getAttribute('srcset')).toContain(
      'notifications-audience--mobile.webp'
    );
  });
});

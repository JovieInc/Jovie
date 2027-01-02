import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BottomTabBar } from './BottomTabBar';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  [320, 195.03125],
  [360, 201.03125],
  [375, 201.03125],
  [390, 204],
])(
  'holds the two-line artist fold through rounding at %ipx and releases at Home',
  async (width, fold) => {
    render(
      <div data-public-phone='true' data-testid='phone'>
        <div
          className='profile-content-scroll-region'
          data-testid='profile-content-scroll'
        >
          <BottomTabBar
            activeTab='profile'
            hasTourDates={false}
            onTabSelect={vi.fn()}
          />
        </div>
      </div>
    );
    const phone = screen.getByTestId('phone');
    const scroll = screen.getByTestId('profile-content-scroll');
    const strip = screen.getByTestId('profile-tab-bar');
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 47, width, 699)
    );
    vi.spyOn(strip, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 47 + Math.max(0, fold - scroll.scrollTop), width, 48)
    );
    const move = async (top: number) => {
      scroll.scrollTop = top;
      fireEvent.scroll(scroll);
      await act(async () => {
        await new Promise(requestAnimationFrame);
      });
    };
    await move(fold - 1);
    expect(phone).not.toHaveAttribute('data-dock');
    await move(Math.round(fold));
    expect(phone).toHaveAttribute('data-dock', 'true');
    await move(fold - 1);
    expect(phone).toHaveAttribute('data-dock', 'true');
    await move(1);
    expect(phone).toHaveAttribute('data-dock', 'true');
    await move(0.03125);
    expect(phone).not.toHaveAttribute('data-dock');
    await move(1);
    expect(phone).not.toHaveAttribute('data-dock');
  }
);

it.each([true, false])(
  'docks on tap and Back with one Safari probe report (phone known at mount: %s)',
  async phoneAtMount => {
    type Notify = (entries: Partial<IntersectionObserverEntry>[]) => void;
    let notify: Notify = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: Notify) {
          notify = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      }
    );
    render(
      <div data-public-phone={phoneAtMount || undefined} data-testid='phone'>
        <div
          className='profile-content-scroll-region'
          data-testid='profile-content-scroll'
        >
          <BottomTabBar
            activeTab='profile'
            hasTourDates={false}
            onTabSelect={vi.fn()}
          />
        </div>
      </div>
    );
    const phone = screen.getByTestId('phone');
    phone.dataset.publicPhone = 'true';
    const scroll = screen.getByTestId('profile-content-scroll');
    const strip = screen.getByTestId('profile-tab-bar');
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 47, 390, 699)
    );
    vi.spyOn(strip, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 47 + Math.max(0, 204 - scroll.scrollTop), 390, 48)
    );
    act(() =>
      notify([
        {
          isIntersecting: false,
          boundingClientRect: new DOMRect(0, 249, 1, 1),
          rootBounds: scroll.getBoundingClientRect(),
        },
      ])
    );
    const move = async (top: number) => {
      scroll.scrollTop = top;
      fireEvent.scroll(scroll);
      await act(async () => {
        await new Promise(requestAnimationFrame);
      });
    };
    await move(100);
    expect(phone).not.toHaveAttribute('data-dock');
    await move(204);
    expect(phone).toHaveAttribute('data-dock', 'true');
    await move(805);
    await move(100);
    expect(phone).toHaveAttribute('data-dock', 'true');
    await move(0);
    expect(phone).not.toHaveAttribute('data-dock');
    await move(204);
    expect(phone).toHaveAttribute('data-dock', 'true');
    await move(0.03125);
    act(() =>
      notify([
        {
          isIntersecting: false,
          boundingClientRect: new DOMRect(0, 45, 1, 1),
          rootBounds: scroll.getBoundingClientRect(),
        },
      ])
    );
    expect(phone).not.toHaveAttribute('data-dock');
  }
);

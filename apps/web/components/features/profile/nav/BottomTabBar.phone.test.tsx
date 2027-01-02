import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BottomTabBar } from './BottomTabBar';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([true, false])(
  'docks on tap and Back with one Safari probe report (phone known at mount: %s)',
  phoneAtMount => {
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
    const move = (top: number) => {
      scroll.scrollTop = top;
      fireEvent.scroll(scroll);
    };
    move(100);
    expect(phone).not.toHaveAttribute('data-dock');
    move(204);
    expect(phone).toHaveAttribute('data-dock', 'true');
    move(805);
    move(100);
    expect(phone).toHaveAttribute('data-dock', 'true');
    move(0);
    expect(phone).not.toHaveAttribute('data-dock');
    move(204);
    expect(phone).toHaveAttribute('data-dock', 'true');
  }
);

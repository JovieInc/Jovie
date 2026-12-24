// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  findScroller,
  paneIndexOf,
  scrollsSideways,
} from './profile-tab-panes-geometry';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('profile tab pane geometry (JOV-18075)', () => {
  it('puts Home and the first tab on pane 0', () => {
    const tabs = ['listen', 'tour', 'about'] as const;
    expect(paneIndexOf(tabs, 'profile')).toBe(0);
    expect(paneIndexOf(tabs, 'listen')).toBe(0);
    expect(paneIndexOf(tabs, 'about')).toBe(2);
    expect(paneIndexOf(['listen', 'about'], 'tour')).toBe(0);
  });

  it('scrolls the panes with the region, or the page in natural flow', () => {
    document.body.innerHTML =
      '<div id="region" style="overflow-y:auto"><div id="track"></div></div>';
    const track = document.getElementById('track') as HTMLElement;
    expect(findScroller(track)?.id).toBe('region');
    (document.getElementById('region') as HTMLElement).style.overflowY =
      'visible';
    expect(findScroller(track)).toBe(document.scrollingElement);
  });

  it('leaves a sideways scroller its own swipe', () => {
    document.body.innerHTML =
      '<div id="stop"><div id="strip" style="overflow-x:auto"><img id="photo"></div></div>';
    const strip = document.getElementById('strip') as HTMLElement;
    const stop = document.getElementById('stop') as HTMLElement;
    const photo = document.getElementById('photo');
    let contentWidth = 900;
    Object.defineProperty(strip, 'scrollWidth', { get: () => contentWidth });
    Object.defineProperty(strip, 'clientWidth', { value: 300 });
    expect(scrollsSideways(photo, stop)).toBe(true);
    contentWidth = 300;
    expect(scrollsSideways(photo, stop)).toBe(false);
  });
});

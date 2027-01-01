import { describe, expect, it } from 'vitest';
import {
  isProfileMenuOpener,
  resolveProfileMenuOpener,
} from './profile-menu-opener';

describe('resolveProfileMenuOpener', () => {
  it('returns a connected stored opener', () => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', 'Menu');
    button.setAttribute('aria-haspopup', 'dialog');
    document.body.appendChild(button);
    expect(resolveProfileMenuOpener(button)).toBe(button);
    button.remove();
  });

  it('falls back to a live Menu trigger when the stored node was unmounted', () => {
    const detached = document.createElement('button');
    detached.setAttribute('aria-label', 'Menu');
    detached.setAttribute('aria-haspopup', 'dialog');

    const live = document.createElement('button');
    live.setAttribute('aria-label', 'Menu');
    live.setAttribute('aria-haspopup', 'dialog');
    document.body.appendChild(live);

    expect(resolveProfileMenuOpener(detached)).toBe(live);
    live.remove();
  });

  it('detects profile menu openers', () => {
    const menu = document.createElement('button');
    menu.setAttribute('aria-label', 'Menu');
    menu.setAttribute('aria-haspopup', 'dialog');
    expect(isProfileMenuOpener(menu)).toBe(true);
    expect(isProfileMenuOpener(document.createElement('button'))).toBe(false);
  });
});

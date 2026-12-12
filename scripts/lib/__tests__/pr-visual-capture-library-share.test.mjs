import { describe, expect, it, vi } from 'vitest';
import { hasAppFixtureCaptureState } from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import {
  hasLibraryWorkShareState,
  prepareLibraryWorkShare,
} from '../../../.github/scripts/pr-visual-capture-library-share.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const WORK = '/renders/surfaces/library-work';
const SHARE = `${WORK}?capture=share`;
const RELEASE = 'Take Me Over';
const OPENED = {
  state: 'library-work-share-menu',
  selectedWork: RELEASE,
  sharePath: ['Share', 'Smart Link', 'TikTok', 'Story'],
  presentationOnly: true,
};

/** A page whose menu items appear once their parent item is hovered, unless
 * `hoverOpens` is false, when only the keyboard (ArrowRight) opens a submenu.
 * @param {{ hoverOpens?: boolean, missing?: string }} [options] */
function menuPage({ hoverOpens = true, missing } = {}) {
  const events = [];
  const shown = new Set(['Share']);
  const children = {
    Share: 'Smart Link',
    'Smart Link': 'TikTok',
    TikTok: 'Story',
  };
  let focused;
  const locator = (name, onClick) => {
    const self = {
      filter: () => self,
      first: () => self,
      click: async options => {
        events.push(`click:${name}:${options?.button ?? 'left'}`);
        onClick?.();
      },
      hover: async () => {
        events.push(`hover:${name}`);
        if (hoverOpens) shown.add(children[name]);
      },
      focus: async () => {
        focused = name;
      },
      scrollIntoViewIfNeeded: async () => {},
      waitFor: async () => {
        if (!shown.has(name) || name === missing)
          throw new Error(`Missing menuitem:${name}`);
      },
    };
    return self;
  };
  const page = {
    events,
    keyboard: {
      press: vi.fn(async key => {
        events.push(`key:${key}`);
        if (key === 'ArrowRight') shown.add(children[focused]);
      }),
    },
    getByRole: (role, { name }) => locator(name),
  };
  const surface = {
    getByText: text => locator(text),
  };
  return { page, surface };
}

describe('library row Share menu capture', () => {
  it('right-clicks the release and opens Share → Smart Link → TikTok without choosing an item', async () => {
    const { page, surface } = menuPage();
    const observed = await prepareLibraryWorkShare(page, surface, RELEASE, 50);
    expect(observed).toEqual(OPENED);
    // The only click is the right-click on the row: nothing is copied or sent.
    expect(page.events.filter(event => event.startsWith('click'))).toEqual([
      `click:${RELEASE}:right`,
    ]);
    expect(page.keyboard.press).not.toHaveBeenCalled();
  });

  it('falls back to the keyboard when hovering does not open a submenu', async () => {
    const { page, surface } = menuPage({ hoverOpens: false });
    await expect(
      prepareLibraryWorkShare(page, surface, RELEASE, 50)
    ).resolves.toEqual(OPENED);
    expect(page.keyboard.press).toHaveBeenCalledTimes(3);
    expect(page.keyboard.press).toHaveBeenCalledWith('ArrowRight');
  });

  it('fails when TikTok offers no placements', async () => {
    const { page, surface } = menuPage({ missing: 'Story' });
    await expect(
      prepareLibraryWorkShare(page, surface, RELEASE, 50)
    ).rejects.toThrow('Missing menuitem:Story');
  });

  it('accepts only the full open path on the share route', () => {
    expect(hasLibraryWorkShareState(OPENED, RELEASE)).toBe(true);
    expect(hasLibraryWorkShareState(OPENED, 'Another Song')).toBe(false);
    expect(
      hasLibraryWorkShareState(
        { ...OPENED, sharePath: ['Share', 'Smart Link'] },
        RELEASE
      )
    ).toBe(false);
    expect(
      hasLibraryWorkShareState({ ...OPENED, presentationOnly: false }, RELEASE)
    ).toBe(false);
    expect(hasAppFixtureCaptureState(SHARE, OPENED)).toBe(true);
    expect(hasLaunchCaptureState(SHARE, OPENED)).toBe(true);
    expect(hasLaunchCaptureState(WORK, OPENED)).toBe(false);
  });

  it.each([
    'apps/web/app/app/(shell)/library/library-share-action.ts',
    'apps/web/lib/utm/placement-tree.ts',
    'apps/web/lib/utm/share-menu-items.ts',
  ])('captures the open Share menu when %s changes', file => {
    const routing = routeChangedFiles([file]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([SHARE]);
  });

  it('captures the Work page and its open Share menu when the producer changes', () => {
    const routing = routeChangedFiles([
      '.github/scripts/pr-visual-capture-library-share.mjs',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([WORK, SHARE]);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { hasAppFixtureCaptureState } from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import {
  assertWorkShareStillOpen,
  hasLibraryWorkShareState,
  LIBRARY_WORK_SHARE_MENU_PATH,
  prepareLibraryWorkShare,
} from '../../../.github/scripts/pr-visual-capture-library-share.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { UTM_PRESET_CATEGORIES } from '../../../apps/web/lib/utm/presets.ts';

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
 * `width` sets the viewport; `offscreen` lists menu surfaces past its edges.
 * @param {{ hoverOpens?: boolean, missing?: string, width?: number, offscreen?: string[] }} [options] */
function menuPage({
  hoverOpens = true,
  missing,
  width = 1440,
  offscreen = [],
} = {}) {
  const events = [];
  const shown = new Set(['Share']);
  const children = {
    Share: 'Smart Link',
    'Smart Link': 'TikTok',
    TikTok: 'Story',
  };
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
      press: vi.fn(async (key, options) => {
        events.push(`key:${name}:${key}:${options?.timeout}`);
        if (key === 'ArrowRight') shown.add(children[name]);
      }),
      isVisible: async () => shown.has(name) && name !== missing,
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
      press: vi.fn(async () => {
        throw new Error('untimed page.keyboard.press used');
      }),
    },
    evaluate: vi.fn(async () => offscreen),
    getByRole: (role, { name }) => locator(name),
    viewportSize: () => ({ width, height: 844 }),
  };
  const surface = {
    getByText: text => locator(text),
  };
  return { page, surface, hide: name => shown.delete(name) };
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
    expect(page.events.some(event => event.startsWith('key:'))).toBe(false);
  });

  it('falls back to the keyboard when hovering does not open a submenu', async () => {
    const { page, surface } = menuPage({ hoverOpens: false });
    await expect(
      prepareLibraryWorkShare(page, surface, RELEASE, 50)
    ).resolves.toEqual(OPENED);
    // Each submenu opens with a timed press on its own trigger.
    expect(page.events.filter(event => event.startsWith('key:'))).toEqual([
      'key:Share:ArrowRight:50',
      'key:Smart Link:ArrowRight:50',
      'key:TikTok:ArrowRight:50',
    ]);
    expect(page.keyboard.press).not.toHaveBeenCalled();
  });

  it('opens each submenu with the keyboard on a phone, without hovering', async () => {
    const { page, surface } = menuPage({ width: 390 });
    await expect(
      prepareLibraryWorkShare(page, surface, RELEASE, 50)
    ).resolves.toEqual(OPENED);
    expect(
      page.events.filter(event => event !== `click:${RELEASE}:right`)
    ).toEqual([
      'key:Share:ArrowRight:50',
      'key:Smart Link:ArrowRight:50',
      'key:TikTok:ArrowRight:50',
    ]);
  });

  it.each([390, 1440])(
    'requires the visible Share path at screenshot time (%ipx)',
    async width => {
      const { page, surface, hide } = menuPage({ width });
      await prepareLibraryWorkShare(page, surface, RELEASE, 50);
      const actions = [...page.events];
      await assertWorkShareStillOpen(page, SHARE);
      hide('Story');
      await expect(assertWorkShareStillOpen(page, SHARE)).rejects.toThrow(
        'Share menu changed during screenshot'
      );
      await assertWorkShareStillOpen(page, WORK);
      expect(page.events).toEqual(actions);
    }
  );

  it('fails when TikTok offers no placements', async () => {
    const { page, surface } = menuPage({ missing: 'Story' });
    await expect(
      prepareLibraryWorkShare(page, surface, RELEASE, 50)
    ).rejects.toThrow('Missing menuitem:Story');
  });

  it('fails when an open menu surface leaves the phone viewport', async () => {
    // The first green phone capture showed the menus clipped off the left
    // edge; a clipped screenshot must fail, not pass as proof.
    const { page, surface } = menuPage({
      width: 390,
      offscreen: ['-170..196'],
    });
    await expect(
      prepareLibraryWorkShare(page, surface, RELEASE, 50)
    ).rejects.toThrow('share menu leaves the 390px viewport: -170..196');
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

  it('walks to a placement the shipped preset library really offers', () => {
    // The placement tree names a social preset "<Channel> <Placement>"; a
    // path to a placement no preset has would time out in CI, not here.
    const [, , channel, placement] = LIBRARY_WORK_SHARE_MENU_PATH;
    const social = UTM_PRESET_CATEGORIES.find(c => c.id === 'social');
    expect(social?.presets.map(preset => preset.label)).toContain(
      `${channel} ${placement}`
    );
  });

  it.each([
    'apps/web/app/app/(shell)/library/library-share-action.ts',
    'apps/web/lib/utm/placement-tree.ts',
    'apps/web/lib/utm/presets.ts',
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

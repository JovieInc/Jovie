/**
 * Unit tests for BottomTabBar (JOV-2022)
 *
 * Covers:
 *  - All four destinations render whether or not events exist
 *  - Active destination is marked with aria-current="page"
 *  - Tab click handler calls onTabSelect with correct mode
 *  - Grid column count matches the shared destination contract
 *  - Get updates is not an equal-weight destination
 *  - Fan-capture flags do not hide Home · Music · Events · About
 *  - One shared flat lens follows the active tab (spring or snap)
 *  - Labels are visible words, and the strip marks itself stuck (JOV-17936)
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BottomTabBarProps } from './BottomTabBar';
import { BottomTabBar } from './BottomTabBar';

// The global setup stubs motion/react; the lens tests need the real springs.
vi.mock('motion/react', async importOriginal => importOriginal());

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeProps(overrides?: Partial<BottomTabBarProps>): BottomTabBarProps {
  return {
    activeTab: 'profile',
    hasTourDates: true,
    isMenuOpen: false,
    onTabSelect: vi.fn(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tab rendering
// ---------------------------------------------------------------------------

describe('BottomTabBar — tab rendering', () => {
  it('renders the shared Home · Music · Events · About destinations', () => {
    render(<BottomTabBar {...makeProps({ hasTourDates: true })} />);
    expect(screen.getByRole('button', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Music' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Events' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Shows' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Alerts' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Get updates' })).toBeNull();
  });

  it('draws each destination as one icon named by its word (Tim, Dec 23)', () => {
    render(<BottomTabBar {...makeProps()} />);
    for (const name of ['Home', 'Music', 'Events', 'About']) {
      const tab = screen.getByRole('button', { name });
      const icons = tab.querySelectorAll('svg');
      expect(icons).toHaveLength(1);
      expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
      expect(icons[0]).toHaveClass('size-5');
      expect(icons[0]).toHaveAttribute('stroke-width', '1.75');
      expect(tab).toHaveTextContent('');
    }
  });

  it('hides Music when the profile has no music (JOV-17936)', () => {
    render(<BottomTabBar {...makeProps({ hasMusic: false })} />);
    expect(screen.queryByRole('button', { name: 'Music' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Home' })).toBeInTheDocument();
  });

  it.each([
    [{ hasTourDates: true, hasMusic: true }, 4],
    [{ hasTourDates: false, hasMusic: true }, 3],
    [{ hasTourDates: false, hasMusic: false }, 2],
  ])('splits the row into equal columns for %o', (flags, count) => {
    const { container } = render(<BottomTabBar {...makeProps(flags)} />);
    expect(screen.getAllByRole('button')).toHaveLength(count);
    const grid = container.querySelector<HTMLElement>(
      '[style*="grid-template-columns"]'
    );
    expect(grid?.style.gridTemplateColumns).toBe(
      `repeat(${count}, minmax(0, 1fr))`
    );
    expect(screen.getByTestId('profile-bottom-nav-indicator').style.width).toBe(
      `${100 / count}%`
    );
  });

  it('hides Events when hasTourDates is false (JOV-14241)', () => {
    render(<BottomTabBar {...makeProps({ hasTourDates: false })} />);
    expect(screen.queryByRole('button', { name: 'Events' })).toBeNull();
    expect(screen.getByRole('button', { name: 'About' })).toBeInTheDocument();
  });

  it('does not let fan-capture flags invent or hide destinations', () => {
    const { container } = render(
      <BottomTabBar
        {...makeProps({
          hasTourDates: true,
          showAlerts: false,
          showAlertsTab: false,
        })}
      />
    );

    expect(screen.getByRole('button', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Music' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Events' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Alerts' })).toBeNull();
    const grid = container.querySelector('[style*="grid-template-columns"]');
    expect(grid?.getAttribute('style')).toContain('repeat(4,');
  });

  it('does not render a More button', () => {
    render(<BottomTabBar {...makeProps()} />);
    expect(
      screen.queryByRole('button', { name: 'More options' })
    ).not.toBeInTheDocument();
  });

  it('renders the nav with accessible label', () => {
    render(<BottomTabBar {...makeProps()} />);
    expect(
      screen.getByRole('navigation', { name: 'Profile Navigation' })
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Active state
// ---------------------------------------------------------------------------

describe('BottomTabBar — active state', () => {
  it('marks the active tab with aria-current="page"', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'listen' })} />);
    expect(screen.getByRole('button', { name: 'Music' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('does not mark inactive tabs with aria-current', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'listen' })} />);
    const homeBtn = screen.getByRole('button', { name: 'Home' });
    expect(homeBtn).not.toHaveAttribute('aria-current', 'page');
    expect(homeBtn.getAttribute('aria-current')).toBeNull();
  });

  it('keeps one icon weight for active and inactive tabs', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'about' })} />);
    const weights = screen
      .getAllByRole('button')
      .map(tab => tab.querySelector('svg')?.getAttribute('stroke-width'));
    expect(new Set(weights)).toEqual(new Set(['1.75']));
  });

  it('does not promote Get updates into a destination when subscribe is requested', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'subscribe' })} />);
    expect(screen.queryByRole('button', { name: 'Alerts' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Get updates' })).toBeNull();
    for (const name of ['Home', 'Music', 'Events', 'About']) {
      expect(screen.getByRole('button', { name })).not.toHaveAttribute(
        'aria-current',
        'page'
      );
    }
  });

  it('draws no pill or box behind the active icon', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'profile' })} />);
    const home = screen.getByRole('button', { name: 'Home' });
    expect(home.className).not.toMatch(/\bbg-/);
    expect(home.className).not.toMatch(/\bborder\b/);
  });

  it('marks the profile tab active by default', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'profile' })} />);
    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('does not mark any primary tab active when menu is open (isMenuOpen=true)', () => {
    render(
      <BottomTabBar
        {...makeProps({ activeTab: 'profile', isMenuOpen: true })}
      />
    );
    // No primary tab should have aria-current when the menu is open
    const buttons = screen.getAllByRole('button');
    for (const btn of buttons) {
      expect(btn).not.toHaveAttribute('aria-current', 'page');
    }
  });
  it('colours active and inactive tabs from the media token, not raw white', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'listen' })} />);
    const music = screen.getByRole('button', { name: 'Music' });
    const home = screen.getByRole('button', { name: 'Home' });
    expect(music).toHaveClass('text-on-media');
    expect(home).toHaveClass('text-on-media/60');
    for (const tab of [music, home]) {
      expect(tab).toHaveAttribute('type', 'button');
      expect(tab.className).not.toContain('text-white');
    }
  });
});

// ---------------------------------------------------------------------------
// Interaction handlers
// ---------------------------------------------------------------------------

describe('BottomTabBar — interaction handlers', () => {
  it('calls onTabSelect with "profile" when Home is clicked', () => {
    const onTabSelect = vi.fn();
    render(<BottomTabBar {...makeProps({ onTabSelect })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(onTabSelect).toHaveBeenCalledTimes(1);
    expect(onTabSelect).toHaveBeenCalledWith('profile');
  });

  it('calls onTabSelect with "listen" when Music is clicked', () => {
    const onTabSelect = vi.fn();
    render(<BottomTabBar {...makeProps({ onTabSelect })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Music' }));
    expect(onTabSelect).toHaveBeenCalledWith('listen');
  });

  it('calls onTabSelect with "tour" when Events is clicked', () => {
    const onTabSelect = vi.fn();
    render(
      <BottomTabBar {...makeProps({ onTabSelect, hasTourDates: true })} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Events' }));
    expect(onTabSelect).toHaveBeenCalledWith('tour');
  });

  it('calls onTabSelect with "about" when About is clicked', () => {
    const onTabSelect = vi.fn();
    render(<BottomTabBar {...makeProps({ onTabSelect })} />);
    fireEvent.click(screen.getByRole('button', { name: 'About' }));
    expect(onTabSelect).toHaveBeenCalledWith('about');
  });

  it('keeps tab selection keyboard-operable', async () => {
    const user = userEvent.setup();
    const onTabSelect = vi.fn();
    render(<BottomTabBar {...makeProps({ onTabSelect })} />);
    const music = screen.getByRole('button', { name: 'Music' });

    music.focus();
    await user.keyboard('{Enter}');

    expect(onTabSelect).toHaveBeenCalledWith('listen');
  });

  it('moves one tab with the arrow keys and stops at the ends (JOV-17936)', () => {
    const onTabSelect = vi.fn();
    render(
      <BottomTabBar {...makeProps({ onTabSelect, activeTab: 'listen' })} />
    );
    const music = screen.getByRole('button', { name: 'Music' });
    fireEvent.keyDown(music, { key: 'ArrowRight' });
    expect(onTabSelect).toHaveBeenLastCalledWith('tour');
    expect(screen.getByRole('button', { name: 'Events' })).toHaveFocus();
    fireEvent.keyDown(music, { key: 'ArrowLeft' });
    expect(onTabSelect).toHaveBeenLastCalledWith('profile');
    onTabSelect.mockClear();
    render(
      <BottomTabBar {...makeProps({ onTabSelect, activeTab: 'about' })} />
    );
    fireEvent.keyDown(screen.getAllByRole('button', { name: 'About' })[1], {
      key: 'ArrowRight',
    });
    expect(onTabSelect).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Grid / layout
// ---------------------------------------------------------------------------

describe('BottomTabBar — grid layout', () => {
  it('has 4 columns when hasTourDates=true', () => {
    const { container } = render(
      <BottomTabBar {...makeProps({ hasTourDates: true })} />
    );
    const grid = container.querySelector('[style*="grid-template-columns"]');
    expect(grid?.getAttribute('style')).toContain('repeat(4,');
  });

  it('has 3 columns when hasTourDates=false (Events hidden)', () => {
    const { container } = render(
      <BottomTabBar {...makeProps({ hasTourDates: false })} />
    );
    const grid = container.querySelector('[style*="grid-template-columns"]');
    expect(grid?.getAttribute('style')).toContain('repeat(3,');
  });

  it('gives every named cell the full 44px row as its hit area', () => {
    const { container } = render(<BottomTabBar {...makeProps()} />);
    const grid = container.querySelector('[style*="grid-template-columns"]');
    expect(grid?.className).toContain('h-11');

    const buttons = container.querySelectorAll('button');
    for (const btn of buttons) {
      expect(btn.className).toContain('h-full');
      expect(btn.getAttribute('aria-label')).toMatch(
        /^(Home|Music|Events|About)$/
      );
    }
  });

  it('tab bar wrapper has data-testid="profile-tab-bar"', () => {
    render(<BottomTabBar {...makeProps()} />);
    expect(screen.getByTestId('profile-tab-bar')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Nav constants integration smoke test
// ---------------------------------------------------------------------------

type ObserverCallback = (entries: Partial<IntersectionObserverEntry>[]) => void;

describe('BottomTabBar — in-page sticky strip (JOV-17936)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders as the sticky in-page strip, not a floating dock', () => {
    render(<BottomTabBar {...makeProps()} />);
    const strip = screen.getByTestId('profile-tab-bar');
    expect(strip).toHaveClass('profile-tab-strip');
    expect(strip.className).not.toContain('profile-floating-tab-bar');
    expect(strip).toHaveAttribute('data-stuck', 'false');
  });

  it('marks itself stuck once its probe scrolls above the scrollport', () => {
    let callback: ObserverCallback = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      vi.fn(function (this: unknown, cb: ObserverCallback) {
        callback = cb;
        return { observe: vi.fn(), disconnect: vi.fn() };
      })
    );
    render(<BottomTabBar {...makeProps()} />);
    const strip = screen.getByTestId('profile-tab-bar');

    act(() => {
      callback([
        {
          isIntersecting: false,
          boundingClientRect: { top: 40 } as DOMRectReadOnly,
          rootBounds: { top: 60 } as DOMRectReadOnly,
        },
      ]);
    });
    expect(strip).toHaveAttribute('data-stuck', 'true');

    act(() => {
      callback([
        {
          isIntersecting: true,
          boundingClientRect: { top: 240 } as DOMRectReadOnly,
          rootBounds: { top: 60 } as DOMRectReadOnly,
        },
      ]);
    });
    expect(strip).toHaveAttribute('data-stuck', 'false');
  });
});

// ---------------------------------------------------------------------------
// Shared lens indicator
// ---------------------------------------------------------------------------

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  );
}

describe('BottomTabBar — shared lens', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders exactly one shared indicator sized to one column', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'listen' })} />);
    const lenses = screen.getAllByTestId('profile-bottom-nav-indicator');
    expect(lenses).toHaveLength(1);
    const [lens] = lenses;
    expect(lens).toHaveAttribute('aria-hidden', 'true');
    expect(lens).toHaveAttribute('data-active-index', '1');
    expect(lens).toHaveAttribute('data-visible', 'true');
    expect(lens.style.width).toBe('25%');
    // The indicator is decoration: it never adds a focusable or named node.
    expect(screen.getAllByRole('button')).toHaveLength(4);
  });

  it('starts on the active column without animating in from the first tab', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'about' })} />);
    const lens = screen.getByTestId('profile-bottom-nav-indicator');
    expect(lens).toHaveAttribute('data-active-index', '3');
    expect(lens.style.transform).toContain('translateX(300%)');
  });

  it('moves the same indicator when the active tab changes', async () => {
    stubReducedMotion(false);
    const { rerender } = render(
      <BottomTabBar {...makeProps({ activeTab: 'profile' })} />
    );
    const lens = screen.getByTestId('profile-bottom-nav-indicator');
    expect(lens).toHaveAttribute('data-active-index', '0');

    rerender(<BottomTabBar {...makeProps({ activeTab: 'tour' })} />);

    const moved = screen.getByTestId('profile-bottom-nav-indicator');
    expect(moved).toBe(lens);
    // Springing, not snapping: the lens has not landed synchronously.
    expect(moved.style.transform).not.toContain('translateX(200%)');
    expect(moved).toHaveAttribute('data-active-index', '2');
    // Label-agnostic: the third destination (tour) is the active cell.
    expect(screen.getAllByRole('button')[2]).toHaveAttribute(
      'aria-current',
      'page'
    );
    // The spring settles on the new column (with a hint of overshoot, it
    // never stays short of the target).
    await waitFor(
      () => {
        expect(moved.style.transform).toContain('translateX(200%)');
      },
      { timeout: 3000 }
    );
  });

  it('snaps the indicator with no stretch when motion is reduced', async () => {
    stubReducedMotion(true);
    const { rerender } = render(
      <BottomTabBar {...makeProps({ activeTab: 'profile' })} />
    );
    rerender(<BottomTabBar {...makeProps({ activeTab: 'about' })} />);

    const lens = screen.getByTestId('profile-bottom-nav-indicator');
    // A snap lands within a frame; a spring would still be mid-flight.
    await waitFor(
      () => {
        expect(lens.style.transform).toContain('translateX(300%)');
      },
      { timeout: 100, interval: 16 }
    );
    expect(lens.style.transform).not.toMatch(/scale[XY]\((?!1\))/);
  });

  it('hides the lens while the menu is open and keeps one indicator mounted', () => {
    render(
      <BottomTabBar {...makeProps({ activeTab: 'listen', isMenuOpen: true })} />
    );
    const lenses = screen.getAllByTestId('profile-bottom-nav-indicator');
    expect(lenses).toHaveLength(1);
    expect(lenses[0]).toHaveAttribute('data-visible', 'false');
    expect(lenses[0]).not.toHaveAttribute('data-active-index');
  });

  it('hides the lens when no primary destination is active', () => {
    render(<BottomTabBar {...makeProps({ activeTab: 'subscribe' })} />);
    expect(screen.getByTestId('profile-bottom-nav-indicator')).toHaveAttribute(
      'data-visible',
      'false'
    );
  });

  it('never scales the hit cell on press', () => {
    stubReducedMotion(false);
    render(<BottomTabBar {...makeProps()} />);
    for (const btn of screen.getAllByRole('button')) {
      expect(btn.className).not.toContain('scale');
    }
  });
});

describe('BottomTabBar — focus ring', () => {
  it('draws each tab focus ring from the canonical focus token', () => {
    render(<BottomTabBar {...makeProps({ hasTourDates: true })} />);

    for (const name of ['Home', 'Music', 'Events']) {
      const tab = screen.getByRole('button', { name });
      expect(tab).toHaveClass(
        'focus-visible:ring-2',
        'focus-visible:ring-focus'
      );
      expect(tab.className).not.toContain('var(--focus-ring)');
    }
  });
});

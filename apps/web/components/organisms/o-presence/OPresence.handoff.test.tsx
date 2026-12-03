import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import {
  requestFullAudioPlayer,
  resetAudioChromeSnapshot,
} from '../audio-chrome-state';
import {
  playTrack,
  resetPlayback,
  visiblePlayControls,
} from './o-presence.test-harness';

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () =>
  import('./o-presence.test-harness').then(mod => mod.playerModule())
);
vi.mock('next/navigation', () => ({
  usePathname: () => '/app/library',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@/lib/desktop/electron-bridge', () => ({
  isElectronRuntime: () => false,
}));
vi.mock('@/lib/service-worker/control', () => ({
  isSwEnabled: () => false,
  unregisterServiceWorker: async () => {},
  registerServiceWorker: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const { PersistentAudioBar } = await import('../PersistentAudioBar');
const { SidebarDockBridge } = await import('../SidebarDockBridge');

const noFeed = vi.fn(async () => Response.json(null));

function Shell() {
  return (
    <>
      <main data-testid='main-panel' />
      <SidebarDockBridge userId='one' collapsed={false} fetchImpl={noFeed} />
      <PersistentAudioBar />
    </>
  );
}

interface FakeAnimation {
  el: Element;
  keyframes: Keyframe[];
  opts: KeyframeAnimationOptions;
  onfinish: (() => void) | null;
  cancelled: boolean;
  finish: () => void;
  cancel: () => void;
}

let animations: FakeAnimation[] = [];
let reduced = false;
const MINI = { left: 10, top: 700, width: 28, height: 28 };
const FULL = { left: 300, top: 800, width: 32, height: 32 };
const LIVE = { left: 150, top: 750, width: 30, height: 30 };

const rectOf = (box: typeof MINI) =>
  ({
    ...box,
    right: box.left + box.width,
    bottom: box.top + box.height,
    x: box.left,
    y: box.top,
    toJSON: () => box,
  }) as DOMRect;

const ghosts = () =>
  [...document.querySelectorAll('[data-o-handoff-ghost]')] as HTMLElement[];
const sidebarO = () => document.querySelector('[data-sidebar-o-presence]');
const hidden = () => [...document.querySelectorAll('[data-o-handoff-hidden]')];

beforeEach(() => {
  resetPlayback();
  resetAudioChromeSnapshot();
  localStorage.clear();
  animations = [];
  reduced = false;
  const root = document.documentElement.style;
  root.setProperty('--duration-cinematic', '420ms');
  root.setProperty('--duration-slow', '250ms');
  root.setProperty('--ease-in-out', 'cubic-bezier(0.65, 0, 0.35, 1)');
  Element.prototype.animate = function animate(
    this: Element,
    keyframes: Keyframe[],
    opts: KeyframeAnimationOptions
  ) {
    const fake: FakeAnimation = {
      el: this,
      keyframes,
      opts,
      onfinish: null,
      cancelled: false,
      finish() {
        this.onfinish?.();
      },
      cancel() {
        this.cancelled = true;
      },
    };
    animations.push(fake);
    return fake as unknown as Animation;
  };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function rect(this: HTMLElement) {
      const anchor = this.getAttribute('data-o-handoff-anchor');
      if (anchor === 'mini') return rectOf(MINI);
      if (anchor === 'full') return rectOf(FULL);
      if (this.hasAttribute('data-o-handoff-ghost')) return rectOf(LIVE);
      return rectOf({ left: 0, top: 0, width: 0, height: 0 });
    }
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (Element.prototype as { animate?: unknown }).animate;
});

describe('mini to full handoff', () => {
  it('flies a ghost from the O to the full play button, one transport throughout', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));

    expect(ghosts()).toHaveLength(1);
    expect(animations).toHaveLength(1);
    const [anim] = animations;
    expect(anim.opts.duration).toBe(420);
    expect(anim.opts.easing).toBe('cubic-bezier(0.65, 0, 0.35, 1)');
    expect(anim.keyframes[0]).toMatchObject({
      transform: 'translate(10px, 700px) scale(1, 1)',
    });
    expect(anim.keyframes.at(-1)).toMatchObject({
      transform: expect.stringContaining('translate(300px, 800px)'),
    });
    // Mid-flight: the ghost is not a control, the real marks are hidden, and
    // exactly one live play button exists.
    expect(ghosts()[0]).toHaveAttribute('aria-hidden', 'true');
    expect(ghosts()[0].querySelector('button')).toBeNull();
    expect(hidden().length).toBeGreaterThan(0);
    expect(visiblePlayControls()).toHaveLength(1);
    expect(sidebarO()).toHaveAttribute('inert');

    act(() => anim.finish());
    expect(ghosts()).toHaveLength(0);
    expect(hidden()).toHaveLength(0);
    expect(visiblePlayControls()).toHaveLength(1);
  });

  it('returns the ghost to the O on Hide Player, on the slow token', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    act(() => animations[0].finish());

    await user.click(screen.getByRole('button', { name: 'Hide Player' }));
    expect(animations).toHaveLength(2);
    expect(animations[1].opts.duration).toBe(250);
    expect(animations[1].keyframes[0]).toMatchObject({
      transform: 'translate(300px, 800px) scale(1, 1)',
    });
    expect(visiblePlayControls()).toHaveLength(1);
    act(() => animations[1].finish());
    expect(ghosts()).toHaveLength(0);
    expect(hidden()).toHaveLength(0);
    expect(sidebarO()).not.toHaveAttribute('inert');
    expect(visiblePlayControls()).toHaveLength(1);
  });

  it('animates transform and opacity only, never layout', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    const allowed = new Set(['transform', 'opacity', 'offset', 'easing']);
    for (const frame of animations[0].keyframes) {
      for (const key of Object.keys(frame)) expect(allowed.has(key)).toBe(true);
    }
    const overlay = ghosts()[0].parentElement as HTMLElement;
    expect(overlay.style.position).toBe('fixed');
    expect(screen.getByTestId('main-panel')).not.toHaveAttribute('style');
    // The dock height resolves in one frame: it never transitions geometry.
    const dock = screen.getByTestId('shell-audio-dock');
    expect(dock.style.transition).not.toMatch(/max-height|margin|height/);
    act(() => animations[0].finish());
  });

  it('survives open then close before the animation ends', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    const first = animations[0];

    await user.click(screen.getByRole('button', { name: 'Hide Player' }));
    // The first flight was cancelled, one ghost remains, and it starts from
    // where the first one was when the press landed.
    expect(first.cancelled).toBe(true);
    expect(ghosts()).toHaveLength(1);
    expect(animations).toHaveLength(2);
    expect(animations[1].keyframes[0]).toMatchObject({
      transform: 'translate(150px, 750px) scale(1, 1)',
    });
    expect(visiblePlayControls()).toHaveLength(1);

    act(() => animations[1].finish());
    expect(ghosts()).toHaveLength(0);
    expect(hidden()).toHaveLength(0);
    expect(sidebarO()).not.toHaveAttribute('inert');
    expect(visiblePlayControls()).toHaveLength(1);
    expect(visiblePlayControls()[0]).toHaveAccessibleName(
      /Pause Midnight Drive/
    );
  });

  it('survives close then open before the animation ends', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    act(() => animations[0].finish());
    await user.click(screen.getByRole('button', { name: 'Hide Player' }));
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    expect(ghosts()).toHaveLength(1);
    act(() => animations.at(-1)?.finish());
    expect(ghosts()).toHaveLength(0);
    expect(hidden()).toHaveLength(0);
    expect(visiblePlayControls()).toHaveLength(1);
    expect(sidebarO()).toHaveAttribute('inert');
  });

  it('snaps with no ghost when the move starts from the keyboard', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    screen.getByRole('button', { name: /Show Player/ }).focus();
    await user.keyboard('{Enter}');
    expect(animations).toHaveLength(0);
    expect(ghosts()).toHaveLength(0);
    expect(hidden()).toHaveLength(0);
    expect(visiblePlayControls()).toHaveLength(1);
  });

  it('snaps when an anchor has no size', () => {
    render(<Shell />);
    playTrack();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => rectOf({ left: 0, top: 0, width: 0, height: 0 })
    );
    act(() => requestFullAudioPlayer());
    expect(animations).toHaveLength(0);
    expect(ghosts()).toHaveLength(0);
    expect(hidden()).toHaveLength(0);
  });

  it('cross-fades with no travel under reduced motion', async () => {
    reduced = true;
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    expect(animations).toHaveLength(1);
    for (const frame of animations[0].keyframes) {
      expect(Object.keys(frame)).not.toContain('transform');
    }
    expect(animations[0].keyframes.map(frame => frame.opacity)).toEqual([1, 0]);
    expect(visiblePlayControls()).toHaveLength(1);
    act(() => animations[0].finish());
    expect(ghosts()).toHaveLength(0);
  });

  it('removes a flight in progress when the shell unmounts', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    unmount();
    expect(ghosts()).toHaveLength(0);
  });
});

describe('focus follows the handoff', () => {
  it('mini to full lands on the full player control', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Hide Player' })
      )
    );
    act(() => animations[0].finish());
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Hide Player' })
    );
  });

  it('full to mini returns to the sidebar expand button, mid-flight and after', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    playTrack();
    await user.click(screen.getByRole('button', { name: /Show Player/ }));
    act(() => animations[0].finish());
    await user.click(screen.getByRole('button', { name: 'Hide Player' }));
    const target = () =>
      document.querySelector(
        '[data-shell-audio-surface="sidebar-compact"] button[data-audio-expand-player]'
      );
    await waitFor(() => expect(document.activeElement).toBe(target()));
    act(() => animations[1].finish());
    expect(document.activeElement).toBe(target());
  });
});

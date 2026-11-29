import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetAudioChromeSnapshot,
  setAudioChromeSnapshot,
} from '@/components/organisms/audio-chrome-state';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ShellAudioDock } from './ShellAudioDock';

let mockPrefersReducedMotion = false;
vi.mock('@/lib/hooks/useReducedMotion', () => ({
  useReducedMotion: () => mockPrefersReducedMotion,
}));

function getDock() {
  return screen.getByTestId('shell-audio-dock');
}

function getDockContent() {
  return screen.getByTestId('shell-audio-dock-content');
}

function publishSnapshot(
  overrides: Partial<Parameters<typeof setAudioChromeSnapshot>[0]> = {}
) {
  act(() => {
    setAudioChromeSnapshot({
      activeTrackId: 'track-1',
      compactPlayerVisible: false,
      fullPlayerVisible: true,
      ...overrides,
    });
  });
}

describe('ShellAudioDock', () => {
  beforeEach(() => {
    mockPrefersReducedMotion = false;
    resetAudioChromeSnapshot();
  });

  it('stays collapsed while idle — zero height, hidden, inert', async () => {
    const { container } = render(
      <ShellAudioDock>
        <div data-testid='player'>Player</div>
      </ShellAudioDock>
    );

    const dock = getDock();
    expect(dock).toHaveAttribute('data-state', 'closed');
    expect(dock).toHaveAttribute('aria-hidden', 'true');
    // JOV-4522: the dock publishes its shared rail-motion slot so
    // certification can sample it alongside the left/right rails.
    expect(dock).toHaveAttribute('data-shell-rail-motion', 'dock');
    expect(dock.style.maxHeight).toBe('0px');
    expect(dock.style.marginTop).toBe('0px');
    await expectNoA11yViolations(container);
  });

  it('reveals in one frame, fading the content on the cinematic token', async () => {
    const { container } = render(
      <ShellAudioDock>
        <div data-testid='player'>Player</div>
      </ShellAudioDock>
    );

    // idle → playing
    publishSnapshot();

    const dock = getDock();
    expect(dock).toHaveAttribute('data-state', 'open');
    expect(dock).toHaveAttribute('aria-hidden', 'false');
    expect(dock.style.maxHeight).toBe('var(--app-shell-audio-bar-max-height)');
    // The height resolves in one frame; only the content fades in.
    expect(dock.style.transition).toBe('none');
    expect(getDockContent().style.transition).toContain(
      'var(--duration-cinematic)'
    );
    expect(getDockContent().style.transition).toContain('var(--ease-in-out)');
    expect(getDockContent().style.opacity).toBe('1');
    expect(getDockContent().style.pointerEvents).toBe('auto');
    await expectNoA11yViolations(container);
  });

  it('keeps the dock open when playback pauses', () => {
    render(
      <ShellAudioDock>
        <div data-testid='player'>Player</div>
      </ShellAudioDock>
    );

    publishSnapshot();
    // playing → paused: fullPlayerVisible is still true (pause keeps the
    // dock visible — only dismiss/stop collapses it).
    publishSnapshot({ fullPlayerVisible: true });

    expect(getDock()).toHaveAttribute('data-state', 'open');
    expect(getDock().style.maxHeight).toBe(
      'var(--app-shell-audio-bar-max-height)'
    );
  });

  it('collapses in one frame when the player is dismissed', async () => {
    const { container } = render(
      <ShellAudioDock>
        <div data-testid='player'>Player</div>
      </ShellAudioDock>
    );

    publishSnapshot();
    expect(getDock()).toHaveAttribute('data-state', 'open');

    // dismissed: chrome snapshot resets to the empty state.
    act(() => {
      resetAudioChromeSnapshot();
    });

    const dock = getDock();
    expect(dock).toHaveAttribute('data-state', 'closed');
    expect(dock).toHaveAttribute('aria-hidden', 'true');
    expect(dock.style.maxHeight).toBe('0px');
    // Hide collapses in one frame too; the content fades on the slow token.
    expect(dock.style.transition).toBe('none');
    expect(getDockContent().style.transition).toContain('var(--duration-slow)');
    expect(getDockContent().style.transition).not.toContain(
      'var(--duration-cinematic)'
    );
    await expectNoA11yViolations(container);
  });

  it('collapses when the full player is hidden to the sidebar mini', () => {
    render(
      <ShellAudioDock>
        <div data-testid='player'>Player</div>
      </ShellAudioDock>
    );

    publishSnapshot();
    publishSnapshot({
      compactPlayerVisible: true,
      fullPlayerVisible: false,
    });

    expect(getDock()).toHaveAttribute('data-state', 'closed');
  });

  it('resolves instantly under prefers-reduced-motion', () => {
    mockPrefersReducedMotion = true;
    render(
      <ShellAudioDock>
        <div data-testid='player'>Player</div>
      </ShellAudioDock>
    );

    publishSnapshot();

    expect(getDock().style.transition).toBe('none');
    expect(getDockContent().style.transition).toBe('none');
    expect(getDockContent().style.transform).toBe('translateY(0)');
  });

  it('hosts a long track row without clipping the dock', async () => {
    const title =
      'Midnight Drive Through the Neon City (Extended Club Mix featuring the Late Night Strings)';
    const { container } = render(
      <ShellAudioDock>
        <p>{title}</p>
      </ShellAudioDock>
    );

    publishSnapshot();

    expect(getDock()).toHaveAttribute('data-state', 'open');
    expect(screen.getByText(title)).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('opens the same way in a right-to-left shell', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ShellAudioDock>
          <p>ليالي المدينة الطويلة</p>
        </ShellAudioDock>
      </div>
    );

    publishSnapshot();

    expect(getDock()).toHaveAttribute('data-state', 'open');
    expect(getDockContent().style.transform).toBe('translateY(0)');
    expect(screen.getByText('ليالي المدينة الطويلة')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

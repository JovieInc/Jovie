import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLIP_HOLD_MS } from '@/components/organisms/o-presence/o-flip';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SidebarONowPlayingMark } from './SidebarONowPlayingMark';

const ART = 'https://cdn.example.com/art.jpg';

function mount(seq: number, reduced = false) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: reduced, addEventListener: vi.fn() }))
  );
  const props = {
    pose: 'pause' as const,
    artworkUrl: ART,
    sidebarActive: true,
    handledSeqRef: { current: 0 },
    decode: async () => true,
  };
  const view = render(<SidebarONowPlayingMark {...props} userStartSeq={0} />);
  view.rerender(<SidebarONowPlayingMark {...props} userStartSeq={seq} />);
  return view;
}

const flipEl = () => document.querySelector('[data-sidebar-o-flip]');

describe('SidebarONowPlayingMark', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the art face, then returns to a lone O face', async () => {
    mount(1);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(flipEl()?.getAttribute('data-sidebar-o-flip')).toBe('art');
    expect(flipEl()?.getAttribute('data-flip-mode')).toBe('flip');
    expect(document.querySelector('img')?.getAttribute('src')).toBe(ART);
    await act(() => vi.advanceTimersByTimeAsync(FLIP_HOLD_MS + 1000));
    expect(flipEl()?.getAttribute('data-sidebar-o-flip')).toBe('rest');
    expect(document.querySelector('img')).toBeNull();
  });

  it('has no axe violations at rest', async () => {
    vi.useRealTimers();
    const { container } = mount(0);
    await expectNoA11yViolations(container);
  });

  it('marks the cross-fade path under reduced motion', async () => {
    mount(1, true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(flipEl()?.getAttribute('data-flip-mode')).toBe('fade');
  });

  it('keeps the art out of the DOM until a flip is cleared', () => {
    mount(0);
    expect(document.querySelector('img')).toBeNull();
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROW_STEP_PX } from '@/lib/dial/dial-layout';
import {
  ACTION_DIAL_MANY as MANY,
  mockActionDialMotion as mockMotion,
  ACTION_DIAL_OPTIONS as OPTIONS,
} from '@/tests/unit/release/ActionDial.test-helpers';
import { ActionDial } from './ActionDial';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const link = () => screen.getByRole('link', { name: /^Stream Now (on|with) / });

describe('ActionDial release reel wheel', () => {
  it('centers the release action without changing the shared default dial', () => {
    const props = {
      options: OPTIONS,
      selectedId: 'spotify',
      actionLabel: 'Stream Now',
      groupLabel: 'Choose a streaming service',
      onSelect: vi.fn(),
    };
    const { rerender } = render(<ActionDial {...props} releaseReel />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(link().parentElement).toHaveClass('top-1/2', '-translate-y-1/2');
    expect(link()).toHaveClass('min-h-11');
    expect(screen.getByRole('option', { name: 'Apple Music' })).toHaveStyle({
      transform: 'translate3d(0, 56px, 0) scale(1)',
    });

    rerender(<ActionDial {...props} />);
    expect(link().parentElement).toHaveClass('top-20');
    expect(link().parentElement).not.toHaveClass('-translate-y-1/2');
  });
  function Wheel({ options }: { readonly options: typeof OPTIONS }) {
    const [selectedId, setSelectedId] = useState(options[0]?.id ?? '');
    return (
      <ActionDial
        options={options}
        selectedId={selectedId}
        onSelect={setSelectedId}
        actionLabel='Stream Now'
        groupLabel='Choose a streaming service'
        releaseReel
      />
    );
  }

  it.each([5, 9])(
    'keeps the action steady while rapidly scrolling and reversing through %i services',
    count => {
      vi.useFakeTimers();
      mockMotion(false);
      const options = MANY.slice(0, count);
      render(<Wheel options={options} />);
      const dial = screen.getByTestId('action-dial');
      const action = link();
      const shell = action.parentElement;
      const animate = vi.fn();
      Object.defineProperty(shell, 'animate', { value: animate });

      const scroll = (direction: number) => {
        fireEvent.wheel(dial, { deltaY: direction * ROW_STEP_PX });
        act(() => {
          vi.advanceTimersByTime(16);
        });
        expect(link()).toBe(action);
        expect(action.parentElement).toBe(shell);
        expect(action).toHaveAttribute('href', options[0].href);
      };
      for (let i = 0; i <= count; i++) scroll(1);
      expect(screen.getByRole('option', { selected: true })).toHaveTextContent(
        options[1].label
      );
      scroll(-1);
      scroll(-1);
      act(() => {
        vi.advanceTimersByTime(1000);
      });

      const last = options[count - 1];
      expect(animate).not.toHaveBeenCalled();
      expect(link()).toBe(action);
      expect(action).toHaveAccessibleName(`Stream Now on ${last.label}`);
      expect(action).toHaveAttribute('href', last.href);
    }
  );

  it('wraps from the last service onto the first in both directions', () => {
    mockMotion(true);
    render(<Wheel options={OPTIONS} />);
    const listbox = screen.getByRole('listbox');
    const offset = (name: string) =>
      screen.getByRole('option', { name }).getAttribute('data-dial-offset');
    expect(offset('Deezer')).toBe('-1');
    fireEvent.keyDown(listbox, { key: 'ArrowUp' });
    expect(link()).toHaveAttribute('href', 'https://deezer.com/song');
    expect(offset('Spotify')).toBe('1');
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    expect(link()).toHaveAttribute('href', 'https://open.spotify.com/song');
  });

  it('keeps every row the same size and fades the neighbours only', () => {
    mockMotion(true);
    render(<Wheel options={OPTIONS} />);
    for (const name of ['Deezer', 'Apple Music']) {
      expect(screen.getByRole('option', { name }).style.transform).toMatch(
        /scale\(1\)$/
      );
    }
    expect(screen.getByRole('option', { name: 'Deezer' })).toHaveStyle({
      transform: 'translate3d(0, -56px, 0) scale(1)',
    });
  });

  it('keeps a two-service reel with ends', () => {
    mockMotion(true);
    render(<Wheel options={OPTIONS.slice(0, 2)} />);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowUp' });
    expect(link()).toHaveAttribute('href', 'https://open.spotify.com/song');
  });
});

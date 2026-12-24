import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  mockActionDialMotion as mockMotion,
  ACTION_DIAL_OPTIONS as OPTIONS,
} from '@/tests/unit/release/ActionDial.test-helpers';
import { ActionDial } from './ActionDial';

afterEach(() => {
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

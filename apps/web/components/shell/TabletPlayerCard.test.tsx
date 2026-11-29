import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { TabletPlayerCard } from './TabletPlayerCard';

const TRACK = {
  trackTitle: 'Lost in the Light',
  artistName: 'Bahamas',
  artworkUrl: 'https://x.invalid/art.jpg',
};

describe('TabletPlayerCard', () => {
  it('returns null when nothing is playing', () => {
    const { container } = render(
      <TabletPlayerCard
        track={{ trackTitle: '', artistName: '', artworkUrl: '' }}
        isPlaying={false}
        currentTime={0}
        duration={0}
        onPlay={() => undefined}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders title, artist, and formatted timestamps', () => {
    const { container } = render(
      <TabletPlayerCard
        track={TRACK}
        isPlaying
        currentTime={78}
        duration={213}
        onPlay={() => undefined}
      />
    );
    expect(screen.getByText('Lost in the Light')).toBeInTheDocument();
    expect(screen.getByText('Bahamas')).toBeInTheDocument();
    expect(screen.getByText('1:18')).toBeInTheDocument();
    expect(screen.getByText('3:33')).toBeInTheDocument();
    expect(container.innerHTML).toContain('border-(--app-shell-frame-seam)');
    expect(container.innerHTML).toContain(
      'bg-(--app-shell-content-surface)/70'
    );
    expect(container.innerHTML).not.toContain('border-white/10');
    // Floating cards take the theme's popover shadow, not a fixed dark one.
    expect(container.innerHTML).toContain('shadow-(--shadow-popover)');
    expect(container.innerHTML).not.toMatch(/shadow-\[[^\]]*rgba/);
    expect(
      container.querySelector('[data-artwork-frame="thumbnail"]')
    ).toBeInTheDocument();
    expect(container.innerHTML).toContain('object-contain');
    expect(container.innerHTML).not.toContain('object-cover');
  });

  it('coerces NaN duration to 0:00', () => {
    render(
      <TabletPlayerCard
        track={TRACK}
        isPlaying={false}
        currentTime={Number.NaN}
        duration={Number.NaN}
        onPlay={() => undefined}
      />
    );
    expect(screen.getAllByText('0:00').length).toBe(2);
  });

  it('fires onPrevious / onPlay / onNext from the transport buttons', () => {
    const onPrevious = vi.fn();
    const onPlay = vi.fn();
    const onNext = vi.fn();
    render(
      <TabletPlayerCard
        track={TRACK}
        isPlaying={false}
        currentTime={0}
        duration={213}
        onPlay={onPlay}
        onPrevious={onPrevious}
        onNext={onNext}
      />
    );
    const playButton = screen.getByRole('button', { name: 'Play' });
    expect(playButton).toHaveAttribute('type', 'button');
    expect(playButton).toHaveClass('h-9', 'w-9', 'rounded-full');

    expect(screen.getByLabelText('Previous')).toHaveAttribute('type', 'button');
    fireEvent.click(screen.getByLabelText('Previous'));
    fireEvent.click(playButton);
    fireEvent.click(screen.getByLabelText('Next'));
    expect(onPrevious).toHaveBeenCalledOnce();
    expect(onPlay).toHaveBeenCalledOnce();
    expect(onNext).toHaveBeenCalledOnce();
  });
});

describe('TabletPlayerCard muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <TabletPlayerCard
        track={TRACK}
        isPlaying
        currentTime={78}
        duration={213}
        onPlay={() => undefined}
      />
    );
    expectTertiaryNotQuaternary();
  });
});

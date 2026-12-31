import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DspQuietRow, displayDspUrl } from './DspQuietRow';

describe('DspQuietRow', () => {
  it('renders a quiet name plus outbound control for a linked DSP', () => {
    render(
      <DspQuietRow
        label='Spotify'
        icon={<span aria-hidden='true'>S</span>}
        href='https://open.spotify.com/album/take-me-over'
        testId='dsp-spotify'
      />
    );

    const row = screen.getByRole('link', { name: /Spotify/ });
    expect(row).toHaveAttribute(
      'href',
      'https://open.spotify.com/album/take-me-over'
    );
    expect(row.className).toContain('hover:bg-surface-1');
    // The shared row dims its text and brightens it on hover (JOV-18374).
    expect(row).toHaveClass('system-b-table-row-base');
    expect(row).toHaveAccessibleName('Spotify');
    expect(row.querySelector('svg')).toHaveClass(
      'shrink-0',
      'opacity-0',
      'group-hover:opacity-100',
      'group-focus-within:opacity-100'
    );
    expect(screen.queryByText('Not found')).not.toBeInTheDocument();
    expect(screen.queryByText('Missing')).not.toBeInTheDocument();
  });

  it('replaces Not found with Find when the provider is unresolved', async () => {
    const user = userEvent.setup();
    const onFind = vi.fn();

    render(
      <DspQuietRow
        label='Apple Music'
        icon={<span aria-hidden='true'>A</span>}
        onFind={onFind}
        testId='dsp-apple'
      />
    );

    expect(screen.queryByText('Not found')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Find' }));
    expect(onFind).toHaveBeenCalledTimes(1);
  });

  it('shows the saved URL and a visible outbound mark when showUrl is set', () => {
    render(
      <DspQuietRow
        label='Tidal'
        icon={<span aria-hidden='true'>T</span>}
        href='https://www.tidal.com/browse/track/77611316'
        showUrl
      />
    );

    const row = screen.getByRole('link', { name: /Tidal/ });
    expect(row).toHaveTextContent('tidal.com/browse/track/77611316');
    expect(row.querySelector('svg')).not.toHaveClass('opacity-0');
    expect(displayDspUrl('https://open.spotify.com/track/abc/')).toBe(
      'open.spotify.com/track/abc'
    );
  });

  it('starts at the drawer content edge with no horizontal inset', () => {
    render(
      <DspQuietRow
        label='Spotify'
        icon={<span aria-hidden='true'>S</span>}
        href='https://open.spotify.com/album/take-me-over'
        testId='dsp-edge'
      />
    );
    expect(screen.getByTestId('dsp-edge').className).toContain('px-0');
  });
});

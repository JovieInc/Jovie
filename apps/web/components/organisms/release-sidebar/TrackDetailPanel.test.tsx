import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TrackForDetail } from './TrackDetailPanel';
import { TrackDetailPanel } from './TrackDetailPanel';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
  }: {
    readonly children: React.ReactNode;
    readonly href: string;
  }) => <a href={href}>{children}</a>,
}));

const { saveTrackTag } = vi.hoisted(() => ({ saveTrackTag: vi.fn() }));
vi.mock('@/app/app/(shell)/dashboard/releases/track-tag-actions', () => ({
  saveTrackTag,
}));

const track: TrackForDetail = {
  title: 'Summer Lights (Radio Edit)',
  smartLinkPath: '/finch/summer-lights/track-1',
  trackNumber: 2,
  discNumber: 1,
  durationMs: 187_000,
  isrc: 'USABC2600001',
  isExplicit: false,
  providers: [
    { key: 'spotify', label: 'Spotify', url: 'https://open.spotify.com/t/1' },
  ],
};

describe('TrackDetailPanel', () => {
  it('offers a next step instead of a private address', () => {
    const visitorBlocker = {
      message: 'Profile private. Check your claim.',
      href: '/claim?state=status',
    };
    render(
      <TrackDetailPanel
        track={{ ...track, visitorBlocker }}
        releaseTitle='Night Ferry'
        onBack={vi.fn()}
      />
    );
    expect(screen.getByText(visitorBlocker.message)).toHaveAttribute(
      'href',
      visitorBlocker.href
    );
    expect(
      screen.queryByRole('button', {
        name: /copy (smart|track|tip|share) link/i,
      })
    ).toBeNull();
  });
  it('renders the back button labelled with the release title', () => {
    render(
      <TrackDetailPanel
        track={track}
        releaseTitle='Summer Lights'
        onBack={vi.fn()}
      />
    );

    expect(screen.getByText(/finch\/summer-lights\/track-1/)).toBeVisible();
    expect(screen.getByText('Summer Lights')).toBeInTheDocument();
    expect(screen.getByText('Summer Lights (Radio Edit)')).toBeInTheDocument();
  });

  it('saves a measured BPM correction and shows the new source', async () => {
    saveTrackTag.mockResolvedValue({ value: 126, source: 'user' });
    render(
      <TrackDetailPanel
        track={{
          ...track,
          profileId: 'profile-1',
          recordingId: 'recording-1',
          tags: { bpm: { value: 124, source: 'measured' } },
        }}
        releaseTitle='Summer Lights'
        onBack={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit BPM' }));
    const input = screen.getByRole('textbox', { name: 'Edit BPM' });
    fireEvent.change(input, { target: { value: '126' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByTitle('Edited by you')).toHaveTextContent('126');
    expect(saveTrackTag).toHaveBeenCalledExactlyOnceWith({
      profileId: 'profile-1',
      recordingId: 'recording-1',
      field: 'bpm',
      draft: '126',
    });
  });

  it('shows the Copy ISRC action only when the track has an ISRC', () => {
    const { rerender } = render(
      <TrackDetailPanel
        track={track}
        releaseTitle='Summer Lights'
        onBack={vi.fn()}
      />
    );
    expect(screen.getByText('Copy ISRC')).toBeInTheDocument();

    rerender(
      <TrackDetailPanel
        track={{ ...track, isrc: null }}
        releaseTitle='Summer Lights'
        onBack={vi.fn()}
      />
    );
    expect(screen.queryByText('Copy ISRC')).not.toBeInTheDocument();
  });
});

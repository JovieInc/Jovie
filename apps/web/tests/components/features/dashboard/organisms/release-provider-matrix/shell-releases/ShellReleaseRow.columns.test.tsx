import { render, screen } from '@testing-library/react';
import { type ComponentPropsWithoutRef, forwardRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';

const toggleTrack = vi.fn().mockResolvedValue(undefined);
const fetchMock = vi.fn();
global.fetch = fetchMock;
let playbackState: {
  activeTrackId: string | null;
  isPlaying: boolean;
  playbackStatus: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
} = {
  activeTrackId: null,
  isPlaying: false,
  playbackStatus: 'idle',
};

beforeEach(() => {
  toggleTrack.mockClear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve([]) });
  playbackState = {
    activeTrackId: null,
    isPlaying: false,
    playbackStatus: 'idle',
  };
});

// Expose the Next Link contract without starting a router in jsdom.
vi.mock('next/link', () => ({
  default: forwardRef<
    HTMLAnchorElement,
    ComponentPropsWithoutRef<'a'> & { readonly prefetch?: boolean }
  >(function TestLink({ prefetch, ...props }, ref) {
    return <a {...props} data-prefetch={String(prefetch)} ref={ref} />;
  }),
}));

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () => ({
  useTrackAudioPlayer: () => ({
    playbackState,
    toggleTrack,
    seek: vi.fn(),
    stop: vi.fn(),
    onError: vi.fn(() => () => undefined),
  }),
}));

const { ShellReleaseRow } = await import(
  '@/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow'
);

function fakeRelease(
  partial: Partial<ReleaseViewModel> & { id: string; title: string }
): ReleaseViewModel {
  return {
    profileId: 'p',
    artistNames: ['Bahamas'],
    status: 'released',
    artworkUrl: 'https://x.invalid/a.jpg',
    slug: partial.title.toLowerCase().replace(/\s+/g, '-'),
    smartLinkPath: `/${partial.title.toLowerCase().replace(/\s+/g, '-')}`,
    providers: [],
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    ...partial,
  } as ReleaseViewModel;
}

describe('ShellReleaseRow showcase columns', () => {
  const dspRelease = fakeRelease({
    id: 'r-cols',
    title: 'Column Check',
    releaseDate: '2020-01-01',
    weeklyStreams: 243,
    weeklyClickSeries: [1, 3, 2, 5, 4, 6, 8],
    providers: [
      { key: 'spotify', label: 'Spotify', url: 'https://x.invalid/s' },
    ] as never,
  });

  it('renders no DSP icon cluster in the row', () => {
    render(
      <ul>
        <ShellReleaseRow
          release={dspRelease}
          isSelected={false}
          onSelect={() => undefined}
        />
      </ul>
    );
    expect(screen.queryByRole('button', { name: /^View DSP/i })).toBeNull();
    expect(screen.queryByText('Spotify')).toBeNull();
    expect(screen.getByText(/ago$/)).toBeInTheDocument();
  });

  it('shows the open-link icon on row hover or focus only', () => {
    render(
      <ShellReleaseRow
        release={dspRelease}
        isSelected={false}
        onSelect={() => undefined}
      />
    );
    const link = screen.getByRole('link', {
      name: 'Open smart link for Column Check',
    });
    expect(link.className).toContain('opacity-0');
    expect(link.className).toContain('group-hover/row:opacity-100');
    expect(link.className).toContain('focus-visible:opacity-100');
  });

  it('renders the sparkline with real series data', () => {
    render(
      <ShellReleaseRow
        release={dspRelease}
        isSelected={false}
        onSelect={() => undefined}
      />
    );
    const spark = screen.getByTestId('shell-release-sparkline');
    expect(spark.getAttribute('width')).toBe('60');
    expect(spark.getAttribute('height')).toBe('16');
  });

  it('hides the sparkline when there is no series', () => {
    render(
      <ShellReleaseRow
        release={{ ...dspRelease, weeklyClickSeries: null }}
        isSelected={false}
        onSelect={() => undefined}
      />
    );
    expect(screen.queryByTestId('shell-release-sparkline')).toBeNull();
    expect(
      screen.getByTestId('shell-release-weekly-streams').textContent
    ).toContain('243');
  });
});

describe('ShellReleaseRow Display menu columns', () => {
  it('drops the clicks and released columns when the Display menu hides them', () => {
    render(
      <ul>
        <ShellReleaseRow
          release={fakeRelease({
            id: 'r-hide',
            title: 'Hide Columns',
            releaseDate: '2020-01-01',
            weeklyStreams: 12,
            status: 'draft',
          })}
          isSelected={false}
          onSelect={() => undefined}
          hiddenColumns={new Set(['clicks', 'released', 'status'])}
        />
      </ul>
    );
    expect(screen.queryByTestId('shell-release-weekly-streams')).toBeNull();
    expect(screen.queryByText(/ago$/)).toBeNull();
    expect(screen.queryByText('Draft')).toBeNull();
  });
});

describe('ShellReleaseRow quiet status and date (JOV-17928)', () => {
  it('renders status as a dot plus text and the date as plain text', () => {
    render(
      <ul>
        <ShellReleaseRow
          release={fakeRelease({
            id: 'r-quiet',
            title: 'Quiet Row',
            releaseDate: '2020-01-01',
            status: 'draft',
          })}
          isSelected={false}
          onSelect={() => undefined}
        />
      </ul>
    );
    const status = screen.getByText('Draft');
    const cell = status.closest('[data-status-cell]');
    expect(cell?.getAttribute('data-status-cell')).toBe('neutral');
    expect(cell?.className).not.toMatch(/\b(?:border|rounded|bg-)/);

    const date = screen.getByTestId('shell-release-date');
    expect(date.textContent).toMatch(/ago$/);
    expect(date.className).not.toMatch(/\b(?:border|rounded|bg-)/);
    expect(date.querySelector('svg')).toBeNull();
  });
});

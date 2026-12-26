import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreatorPlacementsPanel } from './CreatorPlacementsPanel';

vi.mock('@/components/feedback', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const PROFILE = '00000000-0000-4000-8000-000000000001';
const RELEASE = '00000000-0000-4000-8000-000000000002';
const REC_MAY = '00000000-0000-4000-8000-000000000003';
const REC_JUNE = '00000000-0000-4000-8000-000000000004';

const placements = {
  recordings: [
    {
      recordingId: REC_MAY,
      title: 'May Fit',
      placements: [
        {
          id: 'p1',
          platformVideoId: 'AAAAAAAAAA1',
          videoUrl: 'https://www.youtube.com/watch?v=AAAAAAAAAA1',
          videoTitle: 'Morning Run',
          channelId: null,
          channelName: 'Creator One',
          publishedAt: null,
          availability: 'unavailable',
          source: 'thematic',
          lastObservedAt: '2024-03-01T00:00:00.000Z',
          viewCount: 1000,
          viewCountObservedAt: '2024-03-01T00:00:00.000Z',
        },
      ],
    },
    { recordingId: REC_JUNE, title: 'June Run', placements: [] },
  ],
  placementCount: 1,
  uniqueVideoCount: 1,
  uniqueChannelCount: 1,
  repeatChannelCount: 0,
  lastObservedAt: '2024-03-01T00:00:00.000Z',
};

const preview = {
  totalRowCount: 3,
  placementRowCount: 3,
  uniqueVideoCount: 3,
  duplicateRowCount: 0,
  rejected: {},
  songs: [
    {
      songKey: 'isrc:USS1Z2400001',
      songTitle: 'May Fit',
      artist: null,
      isrc: 'USS1Z2400001',
      rowCount: 1,
      uniqueVideoCount: 1,
      match: 'isrc',
      suggestedRecordingId: REC_MAY,
      candidateRecordingIds: [REC_MAY],
    },
    {
      songKey: 'title:may fit (sped up)|',
      songTitle: 'May Fit (Sped Up)',
      artist: null,
      isrc: null,
      rowCount: 2,
      uniqueVideoCount: 2,
      match: 'ambiguous',
      suggestedRecordingId: null,
      candidateRecordingIds: [REC_MAY],
    },
  ],
  recordings: [
    { id: REC_MAY, title: 'May Fit', isrc: 'USS1Z2400001' },
    { id: REC_JUNE, title: 'June Run', isrc: null },
  ],
};

function respond(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

afterEach(() => vi.unstubAllGlobals());

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CreatorPlacementsPanel
        profileId={PROFILE}
        releaseId={RELEASE}
        disabled={false}
      />
    </QueryClientProvider>
  );
}

describe('CreatorPlacementsPanel', () => {
  it('shows provider-reported videos with views and availability', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => respond({ placements }))
    );
    mount();
    expect(await screen.findByText(/1 video from 1 channel/)).toBeTruthy();
    expect(
      screen.getByText(/Reported by Thematic, last observed Mar 1, 2024/)
    ).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: /Morning Run · Creator One/ })
        .getAttribute('href')
    ).toBe('https://www.youtube.com/watch?v=AAAAAAAAAA1');
    expect(
      screen.getByText('1,000 video views on Mar 1, 2024 · Removed or private')
    ).toBeTruthy();
    expect(screen.queryByText(/June Run ·/)).toBeNull();
  });

  it('imports only songs the artist confirmed', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (!init?.method || init.method === 'GET')
        return respond({ placements });
      const body = JSON.parse(String(init.body));
      return body.mode === 'preview'
        ? respond({ preview })
        : respond({
            result: {
              importId: 'i',
              placementCount: 1,
              newSnapshotCount: 1,
              uniqueVideoCount: 1,
              unmatchedRowCount: 2,
              rejectedRowCount: 0,
            },
          });
    });
    vi.stubGlobal('fetch', fetchMock);
    mount();
    await screen.findByText(/1 video from 1 channel/);
    const file = new File(['Song,Video URL\n'], 'export.csv', {
      type: 'text/csv',
    });
    fireEvent.change(screen.getByLabelText('Thematic Export CSV'), {
      target: { files: [file] },
    });
    expect(
      await screen.findByText('Several editions, choose one', { exact: false })
    ).toBeTruthy();
    const matches = screen.getAllByRole('button', { name: /Song match for/ });
    expect(matches[0]).toHaveTextContent('May Fit · USS1Z2400001');
    expect(matches[1]).toHaveTextContent('Leave unmatched');
    await user.click(
      screen.getByRole('button', { name: /Song match for May Fit \(Sped Up\)/ })
    );
    expect(
      screen.getByRole('menuitemradio', { name: 'Leave unmatched' })
    ).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{Escape}');
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 title' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const importCall = fetchMock.mock.calls.find(
      ([, init]) =>
        init?.body && JSON.parse(String(init.body)).mode === 'import'
    );
    expect(JSON.parse(String(importCall?.[1]?.body)).mappings).toEqual({
      'isrc:USS1Z2400001': REC_MAY,
    });
  });
});

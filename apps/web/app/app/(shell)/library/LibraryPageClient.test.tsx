import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

const { discardDrafts, replace, search } = vi.hoisted(() => ({
  discardDrafts: vi.fn(),
  replace: vi.fn(),
  search: { value: '' },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/library',
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search.value),
}));
vi.mock('../dashboard/releases/ReleaseCatalogPageClient', () => ({
  ReleaseCatalogPageClient: ({
    view,
    teleprompterTakes = [],
    teleprompterTakesPending = false,
    onImportYouTube,
    youtubeVideos = [],
  }: {
    readonly view: string;
    readonly teleprompterTakes?: readonly unknown[];
    readonly teleprompterTakesPending?: boolean;
    readonly onImportYouTube?: () => void;
    readonly youtubeVideos?: readonly unknown[];
  }) => (
    <div
      data-catalog-view={view}
      data-take-count={teleprompterTakes.length}
      data-takes-pending={String(teleprompterTakesPending)}
      data-import-action={typeof onImportYouTube}
      data-video-count={youtubeVideos.length}
    >
      Catalog panel
    </div>
  ),
}));
vi.mock('./CreatorDocumentsWorkspace', () => ({
  CreatorDocumentsWorkspace: ({
    onUnsavedDraftChange,
    onDiscardDraftsReady,
  }: {
    onUnsavedDraftChange: (hasDraft: boolean) => void;
    onDiscardDraftsReady: (discard: () => void) => void;
  }) => {
    onDiscardDraftsReady(discardDrafts);
    return (
      <div>
        Documents panel
        <button type='button' onClick={() => onUnsavedDraftChange(true)}>
          Mark document dirty
        </button>
      </div>
    );
  },
}));

import { LibraryPageClient } from './LibraryPageClient';

describe('LibraryPageClient stages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search.value = '';
  });

  it.each([true, false])(
    'keeps saved videos but does not offer YouTube in Add (connected=%s)',
    youtubeConnected => {
      render(
        <LibraryPageClient
          creatorProfileId='profile-1'
          merchCards={[]}
          youtubeConnected={youtubeConnected}
          youtubeVideos={[
            {
              id: 'saved',
              videoId: 'video-1',
              title: 'Saved video',
              url: 'https://youtube.com/watch?v=video-1',
              publishedAt: null,
              durationSeconds: null,
              contentType: 'music_video',
              classificationConfidence: null,
              thumbnailUrl: null,
              releaseLink: { releaseId: 'release-1', isrc: null },
            },
          ]}
        />
      );
      const catalog = screen.getByText('Catalog panel');
      expect(catalog).toHaveAttribute('data-import-action', 'undefined');
      expect(catalog).toHaveAttribute('data-video-count', '1');
    }
  );

  it('keeps catalog chrome on a single toolbar by omitting a competing stage row', () => {
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);

    expect(
      screen.queryByRole('tablist', { name: 'Work Stages' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Artist Rules' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import YouTube' })).toBeNull();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Catalog panel');
  });

  it('shows the Work catalog before private studio takes arrive, then adds them', async () => {
    const take = {
      takeId: 'take_1',
      takeNumber: 1,
      title: 'Intro',
      kind: 'promo' as const,
      source: 'script' as const,
      durationMs: 1000,
      kept: false,
      createdAt: '2026-11-08T00:00:00.000Z',
      mediaUrl: '/api/teleprompter/takes/take_1/media',
    };
    const first = Promise.withResolvers<(typeof take)[]>();
    const { rerender } = render(
      <LibraryPageClient
        creatorProfileId='profile-1'
        merchCards={[]}
        teleprompterTakes={first.promise}
      />
    );

    const catalog = screen.getByText('Catalog panel');
    expect(catalog).toHaveAttribute('data-take-count', '0');
    expect(catalog).toHaveAttribute('data-takes-pending', 'true');

    await act(async () => first.resolve([take]));
    expect(catalog).toHaveAttribute('data-take-count', '1');
    expect(catalog).toHaveAttribute('data-takes-pending', 'false');

    // A refresh streams a new list; the current takes stay until it arrives.
    const refreshed = Promise.withResolvers<(typeof take)[]>();
    rerender(
      <LibraryPageClient
        creatorProfileId='profile-1'
        merchCards={[]}
        teleprompterTakes={refreshed.promise}
      />
    );
    expect(catalog).toHaveAttribute('data-take-count', '1');
    await act(async () => refreshed.resolve([]));
    expect(catalog).toHaveAttribute('data-take-count', '0');
  });

  it('stops waiting for studio takes when their stream is cut off', async () => {
    const stream = Promise.withResolvers<never[]>();
    render(
      <LibraryPageClient
        creatorProfileId='profile-1'
        merchCards={[]}
        teleprompterTakes={stream.promise}
      />
    );

    await act(async () => stream.reject(new Error('connection closed')));
    expect(screen.getByText('Catalog panel')).toHaveAttribute(
      'data-takes-pending',
      'false'
    );
  });

  it('opens the releases matrix for the /app/releases library alias', () => {
    search.value = 'view=releases';
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);

    expect(screen.getByText('Catalog panel')).toHaveAttribute(
      'data-catalog-view',
      'list'
    );
  });

  it.each([
    'all',
    'releases',
    'merch',
    'images',
    'videos',
    'audio',
    'documents',
    'archived',
  ])('keeps the asset catalog for the %s preset', preset => {
    search.value = `preset=${preset}&mode=table`;
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);
    expect(screen.getByText('Catalog panel')).toHaveAttribute(
      'data-catalog-view',
      'assets'
    );
  });

  it('keeps the asset catalog for other library view filters', () => {
    search.value = 'view=merch';
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);

    expect(screen.getByText('Catalog panel')).toHaveAttribute(
      'data-catalog-view',
      'assets'
    );
  });

  it('sends artist-rule deep links to settings', () => {
    search.value = 'rules=1';
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);

    expect(replace).toHaveBeenCalledWith(
      `${APP_ROUTES.SETTINGS_PROFILE}?rules=1`
    );
  });

  it('restores the Ideas stage from the URL, including the legacy documents section', () => {
    search.value = 'section=documents';
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);

    expect(screen.getByRole('tabpanel')).toHaveTextContent('Catalog panel');
  });

  it('guards leaving a document editor with an unsaved draft', async () => {
    search.value = 'document=doc-1';
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Mark document dirty' })
    );

    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(replace).not.toHaveBeenCalled();
    expect(discardDrafts).not.toHaveBeenCalled();
  });

  it('purges persisted drafts after confirmed destructive navigation', async () => {
    search.value = 'document=doc-1';
    render(<LibraryPageClient creatorProfileId='profile-1' merchCards={[]} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Mark document dirty' })
    );

    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(discardDrafts).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith('/app/library', { scroll: false });
  });
});

import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { buildLibraryReleaseAssets } from '@/app/app/(shell)/library/library-data';
import * as waveform from '@/app/app/(shell)/library/library-waveform-peaks';
import {
  formatLibraryItemType,
  formatReleaseType,
  LibraryCatalogArtistCell,
  LibraryCatalogArtworkCell,
  LibraryCatalogWaveformCell,
  resolveLibraryStatusGlyph,
} from '@/components/features/library/library-catalog-columns';
import type { ReleaseViewModel } from '@/lib/discography/types';

vi.mock('next/image', () => ({
  default: (
    props: ComponentProps<'img'> & { readonly unoptimized?: boolean }
  ) => {
    const { unoptimized: _unoptimized, ...imgProps } = props;
    return <img alt='' {...imgProps} />;
  },
}));

function buildRelease(
  previewVerification: ReleaseViewModel['previewVerification']
): ReleaseViewModel {
  return {
    profileId: 'profile-1',
    id: 'release-1',
    title: 'Test Release',
    artistNames: ['Test Artist'],
    status: 'released',
    artworkUrl: 'https://example.com/art.jpg',
    slug: 'test-release',
    smartLinkPath: '/artist/test-release',
    providers: [],
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    previewUrl: 'https://example.com/preview.mp3',
    previewVerification,
  };
}

describe('LibraryCatalogWaveformCell', () => {
  it('keeps 24px table artwork in the single caller-owned row frame', () => {
    const [asset] = buildLibraryReleaseAssets([buildRelease('verified')]);

    render(<LibraryCatalogArtworkCell asset={asset!} />);

    const thumbnail = screen.getByTestId('library-media-thumbnail-release-1');
    expect(thumbnail).toHaveAttribute('data-artwork-frame', 'thumbnail');
    expect(thumbnail).toHaveClass('h-6', 'w-6');
    expect(thumbnail.querySelector('img')).toHaveClass(
      'h-full',
      'w-full',
      'object-contain'
    );
  });

  it('renders the waveform only for a verified preview', () => {
    const [asset] = buildLibraryReleaseAssets([buildRelease('verified')]);

    render(<LibraryCatalogWaveformCell asset={asset!} />);

    const cell = screen.getByTestId('library-catalog-waveform-release-1');
    expect(cell).toHaveAttribute('data-audio-state', 'verified');
    expect(cell.querySelector('svg')).toBeInTheDocument();
  });

  it('keeps bar coordinates stable across small floating-point differences', () => {
    const [asset] = buildLibraryReleaseAssets([buildRelease('verified')]);
    const peaks = vi.spyOn(waveform, 'libraryWaveformPeaks');
    function renderCoordinates(peak: number) {
      peaks.mockReturnValue(Array.from({ length: 96 }, () => peak));
      const { unmount } = render(<LibraryCatalogWaveformCell asset={asset!} />);
      const coordinates = screen
        .getByTestId('library-catalog-waveform-release-1')
        .querySelector('line');
      expect(coordinates).toBeInTheDocument();
      const ends = [
        coordinates?.getAttribute('y1'),
        coordinates?.getAttribute('y2'),
      ];
      unmount();
      return ends;
    }

    try {
      expect(renderCoordinates(0.456789123451)).toEqual(
        renderCoordinates(0.456789123449)
      );
    } finally {
      peaks.mockRestore();
    }
  });

  it('keeps unavailable preview slots honest and layout-stable', () => {
    const [asset] = buildLibraryReleaseAssets([buildRelease('fallback')]);

    render(<LibraryCatalogWaveformCell asset={asset!} />);

    const cell = screen.getByTestId('library-catalog-waveform-release-1');
    expect(cell).toHaveAttribute('data-audio-state', 'unavailable');
    expect(cell).toHaveAttribute('aria-label', 'No verified audio preview yet');
    expect(cell).toHaveAttribute('title', 'No verified audio preview yet');
    expect(cell.querySelector('svg')).not.toBeInTheDocument();
    expect(cell).toHaveTextContent('—');
    expect(cell).toHaveClass('h-6', 'w-40');
  });
});

describe('library type data labels (JOV-8963)', () => {
  it('renders the ep release type as EP, never title-cased to "Ep"', () => {
    expect(formatReleaseType('ep')).toBe('EP');
  });

  it('keeps title-casing for multi-word release types', () => {
    expect(formatReleaseType('music_video')).toBe('Music Video');
    expect(formatReleaseType('single')).toBe('Single');
  });

  it('shows the EP data label in the item type column', () => {
    const [asset] = buildLibraryReleaseAssets([
      { ...buildRelease('verified'), releaseType: 'ep' },
    ]);

    expect(formatLibraryItemType(asset!)).toBe('EP');
  });

  it('renders the artist cell with the full billing on one line', () => {
    const [asset] = buildLibraryReleaseAssets([
      {
        ...buildRelease('verified'),
        artistNames: ['A Very Long Collaborative Artist Billing'],
      },
    ]);

    render(<LibraryCatalogArtistCell asset={asset!} />);

    const cell = screen.getByText('A Very Long Collaborative Artist Billing');
    expect(cell).toHaveAttribute(
      'title',
      'A Very Long Collaborative Artist Billing'
    );
    expect(cell).toHaveClass('whitespace-nowrap');
    expect(cell.className).not.toContain('truncate');
  });
});

describe('resolveLibraryStatusGlyph (JOV-9022)', () => {
  it('keeps the canceled X for genuinely lifecycle-archived work', () => {
    const [asset] = buildLibraryReleaseAssets([
      { ...buildRelease('verified'), deletedAt: '2026-07-31' },
    ]);

    expect(resolveLibraryStatusGlyph(asset!)).toEqual({
      state: 'canceled',
      label: 'Archived',
    });
  });

  it('never borrows the canceled X for an archived approval axis on active work', () => {
    const [asset] = buildLibraryReleaseAssets([
      { ...buildRelease('verified'), status: 'scheduled' },
    ]);

    expect(
      resolveLibraryStatusGlyph({ ...asset!, approvalStatus: 'archived' })
    ).toEqual({
      state: 'in_progress',
      label: 'Scheduled · Approval archived',
    });
  });

  it('gives every status-by-approval combination a non-empty accessible label', () => {
    const [asset] = buildLibraryReleaseAssets([buildRelease('verified')]);
    const statuses = ['draft', 'scheduled', 'released'] as const;
    const approvals = [
      'draft',
      'needs_review',
      'approved',
      'archived',
    ] as const;

    for (const status of statuses) {
      for (const approvalStatus of approvals) {
        const spec = resolveLibraryStatusGlyph({
          ...asset!,
          status,
          approvalStatus,
        });
        expect(
          spec.label,
          `${status}/${approvalStatus} glyph must have an accessible name`
        ).not.toEqual('');
        expect(spec.state).not.toEqual('');
      }
    }
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LibraryMediaThumbnail } from '@/app/app/(shell)/library/LibraryMediaThumbnail';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';

vi.mock('next/image', () => ({
  default: (
    props: ComponentProps<'img'> & { readonly unoptimized?: boolean }
  ) => {
    const { unoptimized: _unoptimized, ...imgProps } = props;
    return <img alt='' {...imgProps} />;
  },
}));

function buildAsset(
  overrides: Partial<LibraryReleaseAsset> = {}
): LibraryReleaseAsset {
  return {
    id: 'release-1',
    title: 'Take Me Over',
    artist: 'Tim White',
    artworkUrl: 'https://cdn.example.com/artwork.jpg',
    previewUrl: 'https://cdn.example.com/preview.mp3',
    previewVerification: 'verified',
    videoUrl: null,
    waveformSeed: 17,
    smartLinkPath: '/tim/take-me-over',
    releaseDate: '2026-04-28T00:00:00.000Z',
    releaseType: 'single',
    status: 'released',
    approvalStatus: 'draft',
    profileVisibility: 'visible',
    lifecycleStatus: 'active',
    trackCount: 1,
    providerCount: 1,
    providers: [],
    hasLyrics: true,
    hasArtwork: true,
    hasVideoLinks: false,
    assetKinds: ['artwork', 'preview'],
    genres: [],
    spotifyPopularity: 68,
    targetPlaylistCount: 0,
    isExplicit: false,
    label: null,
    upc: null,
    distributor: null,
    totalDurationMs: 212_000,
    ...overrides,
  };
}

describe('LibraryMediaThumbnail', () => {
  it('renders static artwork when no scrub media is available', () => {
    render(
      <LibraryMediaThumbnail
        asset={buildAsset({ previewUrl: null, videoUrl: null })}
        size='row'
      />
    );

    expect(
      screen.getByTestId('library-media-thumbnail-release-1')
    ).toHaveAttribute('data-preview-mode', 'static');
    expect(
      screen.queryByTestId('library-audio-waveform-thumbnail')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('library-video-scrub-thumbnail')
    ).not.toBeInTheDocument();
  });

  it('asks for the small Spotify cover in rows and the full one elsewhere', () => {
    const full =
      'https://i.scdn.co/image/ab67616d0000b273beaff4dce94552eb07a7d138';
    const small = full.replace('0000b273', '00001e02');
    const source = (
      size: 'row' | 'card' | 'drawer',
      overrides: Partial<LibraryReleaseAsset> = {}
    ) => {
      const { container } = render(
        <LibraryMediaThumbnail
          asset={buildAsset({ artworkUrl: full, ...overrides })}
          size={size}
        />
      );
      return container.querySelector('img');
    };

    expect(source('row')).toHaveAttribute('src', small);
    expect(source('card')).toHaveAttribute('src', full);
    expect(source('drawer')).toHaveAttribute('src', full);

    const plain = source('row', { itemKind: 'merch' });
    expect(plain).toHaveAttribute('src', small);
    fireEvent.error(plain!);
    expect(plain).toHaveAttribute('src', full);
    fireEvent.error(plain!);
    expect(plain).toHaveAttribute('src', full);
  });

  it('does not imply playback for an unverified preview URL', () => {
    render(
      <LibraryMediaThumbnail
        asset={buildAsset({ previewVerification: 'fallback' })}
        size='card'
      />
    );

    expect(
      screen.getByTestId('library-media-thumbnail-release-1')
    ).toHaveAttribute('data-preview-mode', 'static');
    expect(
      screen.queryByTestId('library-audio-waveform-thumbnail')
    ).not.toBeInTheDocument();
  });

  it('keeps compact verified artwork free of waveform chrome', () => {
    render(<LibraryMediaThumbnail asset={buildAsset()} size='row' />);

    expect(
      screen.getByTestId('library-media-thumbnail-release-1')
    ).toHaveAttribute('data-preview-mode', 'static');
    expect(
      screen.queryByTestId('library-audio-waveform-thumbnail')
    ).not.toBeInTheDocument();
  });

  it.each([
    ['card', 'rounded-[7%]'],
    ['drawer', 'rounded-[10%]'],
  ] as const)(
    'maps the %s fallback to the appropriate artwork corner radius',
    (size, expectedRadius) => {
      const { container } = render(
        <LibraryMediaThumbnail
          asset={buildAsset({
            artworkUrl: null,
            previewUrl: null,
            videoUrl: null,
          })}
          size={size}
        />
      );

      expect(
        container.querySelector('[data-artwork-fallback-sleeve="true"]')
      ).toHaveClass(expectedRadius);
      expect(
        screen.getByTestId('library-media-thumbnail-release-1')
      ).toHaveAttribute(
        'data-artwork-frame',
        size === 'drawer' ? 'hero' : 'default'
      );
    }
  );

  it('uses a flat, subtly rounded fallback for row thumbnails', () => {
    render(
      <LibraryMediaThumbnail
        asset={buildAsset({
          artworkUrl: null,
          previewUrl: null,
          videoUrl: null,
        })}
        size='row'
      />
    );

    const thumbnail = screen.getByTestId('library-media-thumbnail-release-1');
    expect(thumbnail).toHaveAttribute('data-artwork-frame', 'thumbnail');
    expect(thumbnail).toHaveClass(
      'rounded-xs',
      'border-0',
      'outline-none',
      'shadow-none'
    );
    expect(
      thumbnail.querySelector('[data-artwork-fallback="true"]')
    ).toHaveAttribute('data-artwork-fallback-compact', 'true');
    expect(
      thumbnail.querySelector('[data-artwork-fallback-sleeve="true"]')
    ).toBeNull();
  });

  it('preserves the real artwork image inside the caller-owned row frame', () => {
    const { container } = render(
      <LibraryMediaThumbnail
        asset={buildAsset({ previewUrl: null, videoUrl: null })}
        size='row'
        className='h-9 w-9'
      />
    );

    const image = container.querySelector('img');
    expect(image).toHaveAttribute('src', 'https://cdn.example.com/artwork.jpg');
    expect(image).toHaveClass('h-full', 'w-full', 'object-contain');
    expect(image).not.toHaveClass('h-10', 'w-10', 'object-cover');
    expect(
      screen
        .queryByTestId('library-media-thumbnail-release-1')
        ?.querySelector('[data-artwork-fallback="true"]')
    ).toBeNull();
  });

  it('rejects the deliberate-red cropped media-card thumbnail recipe', () => {
    const { container } = render(
      <>
        <div data-testid='cropped-library-thumbnail-fixture'>
          <img
            alt=''
            data-testid='cropped-library-thumbnail-fixture-image'
            className='h-10 w-10 object-cover'
          />
        </div>
        <LibraryMediaThumbnail
          asset={buildAsset({
            id: 'merch-1',
            itemKind: 'merch',
            title: 'Never Say A Word Hoodie',
            previewUrl: null,
            videoUrl: null,
          })}
          size='card'
        />
      </>
    );

    expect(
      screen.getByTestId('cropped-library-thumbnail-fixture-image')
    ).toHaveClass('object-cover');
    const productionImage = container.querySelector(
      '[data-testid="library-media-thumbnail-merch-1"] img'
    );
    expect(productionImage).toHaveClass('object-contain', 'h-full', 'w-full');
    expect(productionImage).not.toHaveClass('object-cover');
  });

  it('keeps verified audio thumbnails static while playback is owned by card actions', () => {
    render(<LibraryMediaThumbnail asset={buildAsset()} size='card' />);

    const thumbnail = screen.getByTestId('library-media-thumbnail-release-1');
    expect(thumbnail).toHaveAttribute('data-preview-mode', 'static');
    expect(
      screen.queryByTestId('library-media-scrub-surface-release-1')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('library-audio-waveform-thumbnail')
    ).not.toBeInTheDocument();
  });

  it('keeps merch and image thumbnails free of hover zoom chrome', () => {
    render(
      <LibraryMediaThumbnail
        asset={buildAsset({
          itemKind: 'merch',
          previewUrl: null,
          videoUrl: null,
        })}
        size='card'
      />
    );

    expect(
      screen.queryByTestId('library-artwork-hover-zoom-surface')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('library-artwork-hover-zoom-popover')
    ).not.toBeInTheDocument();
  });

  it('keeps video thumbnails static while playback is owned by card actions', () => {
    render(
      <LibraryMediaThumbnail
        asset={buildAsset({
          videoUrl: 'https://cdn.example.com/canvas.mp4',
        })}
        size='card'
      />
    );

    const thumbnail = screen.getByTestId('library-media-thumbnail-release-1');
    expect(thumbnail).toHaveAttribute('data-preview-mode', 'static');
    expect(
      screen.queryByTestId('library-media-scrub-surface-release-1')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('library-video-scrub-thumbnail')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('library-audio-waveform-thumbnail')
    ).not.toBeInTheDocument();
  });
});

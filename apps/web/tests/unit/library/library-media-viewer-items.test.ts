import { describe, expect, it } from 'vitest';
import {
  buildLibraryMediaViewerItems,
  libraryAssetViewerMedia,
  libraryAssetViewerTarget,
} from '@/app/app/(shell)/library/library-media-viewer-items';
import { buildLibraryTakeAssets } from '@/app/app/(shell)/library/library-take-assets';
import { buildAsset } from './library-surface-fixtures';

const [take] = buildLibraryTakeAssets(
  [
    {
      takeId: 'abc',
      takeNumber: 2,
      title: 'Intro',
      kind: 'promo',
      source: 'script',
      durationMs: 9_000,
      kept: true,
      createdAt: '2026-11-01T00:00:00.000Z',
      mediaUrl: '/api/teleprompter/takes/abc/media',
    },
  ],
  'Tim White'
);
if (!take) throw new Error('take fixture missing');

describe('libraryAssetViewerMedia', () => {
  it('maps release artwork to an image and a canvas file to a video', () => {
    const items = libraryAssetViewerMedia(
      buildAsset({ videoUrl: 'https://blob.example.com/canvas.mp4' })
    );
    expect(items).toEqual([
      {
        kind: 'image',
        src: 'https://cdn.example.com/artwork.jpg',
        alt: 'Artwork for Take Me Over',
        label: 'Take Me Over',
      },
      {
        kind: 'video',
        src: 'https://blob.example.com/canvas.mp4',
        poster: 'https://cdn.example.com/artwork.jpg',
        alt: 'Canvas video for Take Me Over',
        label: 'Take Me Over',
      },
    ]);
  });

  it('names merch images as product images', () => {
    const [item] = libraryAssetViewerMedia(
      buildAsset({ id: 'merch-1', itemKind: 'merch', title: 'Tour tee' })
    );
    expect(item).toMatchObject({
      kind: 'image',
      alt: 'Product image for Tour tee',
    });
  });

  it('opens a studio take from its same-origin media path, without a poster', () => {
    const items = libraryAssetViewerMedia(take);
    expect(items).toEqual([
      {
        kind: 'video',
        src: '/api/teleprompter/takes/abc/media',
        alt: 'Recording of Intro · Take 2',
        label: 'Intro · Take 2',
      },
    ]);
  });

  it('excludes YouTube items entirely, thumbnail included', () => {
    expect(
      libraryAssetViewerMedia(
        buildAsset({
          itemKind: 'video',
          source: { provider: 'youtube', canonicalId: 'yt1' },
          artworkUrl: 'https://i.ytimg.com/vi/yt1/hqdefault.jpg',
          videoUrl: 'https://www.youtube.com/watch?v=yt1',
        })
      )
    ).toEqual([]);
  });

  it('drops player-page video links even without a YouTube source', () => {
    for (const videoUrl of [
      'https://youtu.be/yt1',
      'https://m.youtube.com/watch?v=yt1',
      'https://vimeo.com/123',
    ]) {
      expect(
        libraryAssetViewerMedia(buildAsset({ videoUrl })).map(item => item.kind)
      ).toEqual(['image']);
    }
  });

  it('never yields a blank or non-http src', () => {
    for (const artworkUrl of [
      null,
      '',
      '   ',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      '//evil.example.com/a.png',
      'not a url',
    ]) {
      expect(
        libraryAssetViewerMedia(buildAsset({ artworkUrl, videoUrl: '  ' }))
      ).toEqual([]);
    }
  });

  it('skips documents', () => {
    expect(
      libraryAssetViewerMedia(
        buildAsset({ itemKind: 'document', catalogType: 'document' })
      )
    ).toEqual([]);
  });
});

describe('buildLibraryMediaViewerItems', () => {
  it('keeps on-screen order and lists a shared file once', () => {
    const items = buildLibraryMediaViewerItems([
      buildAsset({ id: 'a', title: 'A' }),
      buildAsset({ id: 'a-extended', title: 'A (Extended)' }),
      buildAsset({
        id: 'b',
        title: 'B',
        artworkUrl: 'https://cdn.example.com/b.jpg',
      }),
      take,
    ]);
    expect(items.map(item => item.src)).toEqual([
      'https://cdn.example.com/artwork.jpg',
      'https://cdn.example.com/b.jpg',
      '/api/teleprompter/takes/abc/media',
    ]);
    expect(items.every(item => item.src.trim().length > 0)).toBe(true);
  });
});

describe('libraryAssetViewerTarget', () => {
  const asset = buildAsset({ videoUrl: 'https://blob.example.com/canvas.mp4' });

  it('prefers the requested kind and defaults to the first item', () => {
    expect(libraryAssetViewerTarget(asset)?.kind).toBe('image');
    expect(libraryAssetViewerTarget(asset, 'video')?.kind).toBe('video');
    expect(libraryAssetViewerTarget(buildAsset(), 'video')).toBeNull();
  });
});

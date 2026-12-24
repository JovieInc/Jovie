import { describe, expect, it } from 'vitest';
import { resolvePacArt } from './pac-art';

const artist = { image_url: '/tim.jpg', name: 'Tim White' };
const release = { title: 'The Deep End', artworkUrl: '/deep-end.jpg' };

describe('resolvePacArt', () => {
  it('keeps release artwork square', () => {
    const art = resolvePacArt({
      stateKind: 'listen',
      release,
      merchCard: null,
      artist,
    });
    expect(art).toMatchObject({
      url: '/deep-end.jpg',
      alt: 'The Deep End artwork',
      isReleaseArtwork: true,
      isPersonArt: false,
    });
  });

  it('makes the artist photo fallback a circle', () => {
    const art = resolvePacArt({
      stateKind: 'tip',
      release: null,
      merchCard: null,
      artist,
    });
    expect(art.url).toBe('/tim.jpg');
    expect(art.isPersonArt).toBe(true);
    expect(art.fallbackRadiusClassName).toBe('rounded-full');
  });

  it('keeps merch images on the action radius', () => {
    const art = resolvePacArt({
      stateKind: 'merch',
      release,
      merchCard: { primaryImageUrl: '/tee.jpg', title: 'Tour tee' },
      artist,
    });
    expect(art).toMatchObject({
      url: '/tee.jpg',
      alt: 'Tour tee',
      isReleaseArtwork: false,
      isPersonArt: false,
      fallbackRadiusClassName: 'rounded-(--profile-action-radius)',
    });
  });
});

import { describe, expect, it } from 'vitest';
import { previewSourceLabel } from './preview-source-label';

describe('previewSourceLabel', () => {
  it('reads DSP product names from the registry', () => {
    expect(previewSourceLabel('spotify')).toBe('Spotify preview');
    expect(previewSourceLabel('apple_music')).toBe('Apple Music preview');
    expect(previewSourceLabel('deezer')).toBe('Deezer preview');
  });

  it('keeps non-DSP preview sources and an empty source unlabeled by the registry', () => {
    expect(previewSourceLabel('musicfetch')).toBe('MusicFetch preview');
    expect(previewSourceLabel('audio_url')).toBe('Stored audio');
    expect(previewSourceLabel(null)).toBeNull();
    expect(previewSourceLabel(undefined)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { parseTrackTagEdit, readTrackTags } from './track-tags';

describe('track tags', () => {
  it('retains explicit false and cleared BPM over later enrichment', () => {
    expect(
      readTrackTags({
        trackTags: {
          explicit: { value: true, source: 'apple_music' },
          bpm: { value: 128, source: 'measured' },
          title: { value: 'Midnight', source: 'file_tags' },
        },
        userTrackTags: {
          explicit: { value: false, source: 'user' },
          bpm: { value: null, source: 'user' },
        },
      })
    ).toEqual({
      title: { value: 'Midnight', source: 'file_tags' },
      explicit: { value: false, source: 'user' },
      bpm: { value: null, source: 'user' },
    });
  });

  it('normalizes edits and allows clearing optional values', () => {
    expect(parseTrackTagEdit('artists', ' Maya, , Lee ')).toEqual([
      'Maya',
      'Lee',
    ]);
    expect(parseTrackTagEdit('explicit', 'NO')).toBe(false);
    expect(parseTrackTagEdit('bpm', '127.5')).toBe(127.5);
    expect(parseTrackTagEdit('key', ' ')).toBeNull();
  });

  it('rejects invalid values for required fields', () => {
    expect(() => parseTrackTagEdit('title', ' ')).toThrow();
    expect(() => parseTrackTagEdit('explicit', 'maybe')).toThrow();
    expect(() => parseTrackTagEdit('bpm', '1e2')).toThrow();
    expect(() => parseTrackTagEdit('bpm', '-1')).toThrow();
  });
});

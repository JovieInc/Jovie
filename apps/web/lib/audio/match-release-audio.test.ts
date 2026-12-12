import { describe, expect, it } from 'vitest';
import { matchReleaseAudio } from './match-release-audio';

const tracks = [
  { recordingId: 'opener', title: 'The Opener' },
  { recordingId: 'second', title: 'Écho Bleu' },
  { recordingId: 'live', title: 'Écho Bleu (Live)' },
  { recordingId: 'numbered', title: '99 Luftballons' },
  { recordingId: 'duplicate-a', title: 'Interlude' },
  { recordingId: 'duplicate-b', title: 'Interlude' },
];

describe('release audio filename matching', () => {
  const goldenSet = [
    { file: 'the_opener.wav', expected: 'opener' },
    { file: '02 - E\u0301cho_Bleu.flac', expected: 'second' },
    { file: '03. Écho Bleu (Live).mp3', expected: 'live' },
    { file: '99 Luftballons.aiff', expected: 'numbered' },
    { file: 'Interlude.mp3', expected: null },
    { file: 'Echo.wav', expected: null },
    { file: 'Écho Bleu (Unreleased Mix).wav', expected: null },
    { file: 'unknown.mp3', expected: null },
  ];

  it.each(goldenSet)('selects $expected for $file', ({ file, expected }) => {
    expect(matchReleaseAudio(file, tracks)?.recordingId ?? null).toBe(expected);
  });

  it('keeps single-recording uploads compatible with arbitrary filenames', () => {
    expect(matchReleaseAudio('final-v2.wav', tracks.slice(0, 1))).toBe(
      tracks[0]
    );
  });
});

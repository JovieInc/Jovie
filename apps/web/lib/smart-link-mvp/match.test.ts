import { describe, expect, it } from 'vitest';
import { queryNamesRecording } from './match';

const found = { artist: 'Rick Astley', title: 'Never Gonna Give You Up' };

describe('queryNamesRecording', () => {
  it.each([
    ['Rick Astley - Never Gonna Give You Up', true],
    ['never gonna give you up rick astley', true],
    ['Rick Astley  Never Gonna Give You Up!', true],
    ['never gonna give you up', false],
    ['Rick Astley - Never Gonna Give You Up (Remix)', false],
  ])('%s → %s', (query, expected) => {
    expect(queryNamesRecording(query, found)).toBe(expected);
  });
});

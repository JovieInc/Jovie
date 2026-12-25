import { expect, it } from 'vitest';
import { metrics, observe, readArgs, scoreCase } from './release-gate.mjs';

it('uses only read-only resolution and leaves track URL inference under test', () => {
  const url = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';
  expect(readArgs(url)).toEqual(['music', 'resolve', url, '--json']);
  expect(readArgs('Rick Astley - Never Gonna Give You Up')).toEqual([
    'music',
    'resolve',
    'Never Gonna Give You Up',
    '--kind',
    'track',
    '--artist',
    'Rick Astley',
    '--json',
  ]);
  expect(readArgs('a song')).toEqual([
    'music',
    'resolve',
    'a song',
    '--kind',
    'track',
    '--json',
  ]);
});

const url = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';
const song = { title: 'Never Gonna Give You Up', artist: 'Rick Astley' };
const track = { kind: 'track', ...song, isrc: 'GBARL9300135' };
const resolved = {
  ...track,
  status: 'resolved',
  links: [{ provider: 'spotify', url }],
  candidates: [],
};
function score(expectation: object, json: object | null, exit = 0) {
  return scoreCase({ id: 'test', expect: expectation }, { json, exit, ms: 12 });
}

it('requires one JSON answer and usable catalog choices, with no link', () => {
  const choice = { kind: 'choice' };
  const candidate = { ...song, url };
  const valid = { status: 'needs_choice', candidates: [candidate] };
  expect(score(choice, valid, 3).outcome).toBe('correct');
  expect(
    score(choice, {
      ...resolved,
      status: 'ambiguous',
      links: [],
      candidates: [candidate],
    }).outcome
  ).toBe('correct');
  for (const reply of [
    null,
    {},
    { ...valid, pageUrl: 'https://jov.ie/l/x' },
    { ...valid, candidates: [] },
    { ...valid, candidates: [{}] },
    {
      ...valid,
      candidates: [{ ...song, url: url.replace('.com', '.com.test') }],
    },
  ]) {
    expect(score(choice, reply, 3).outcome).not.toBe('correct');
  }
  expect(
    observe({ status: 3, stdout: JSON.stringify(valid) + '\n{}', ms: 12 }).json
  ).toBeNull();
  expect(
    score({ kind: 'reject', exit: 2, error: 'INVALID_INPUT' }, valid, 3).outcome
  ).not.toBe('correct');
  expect(score({ kind: 'unknown' }, valid, 3).outcome).not.toBe('correct');
});

it('checks the edition, URL, entity type and exact provider, including negative controls', () => {
  const expected = { ...track, crossProvider: 'apple_music' };
  for (const change of [
    { title: song.title + ' (Live)' },
    { artist: song.artist + ' Tribute' },
    { isrc: 'GB5KW2103369' },
    { kind: 'artist' },
  ]) {
    expect(score(expected, { ...resolved, ...change }).outcome).not.toBe(
      'correct'
    );
  }
  const apple = 'https://music.apple.com/us/song/123';
  for (const [provider, href, crossProvider] of [
    ['apple_music', apple, true],
    ['not_apple_music', apple, false],
    ['apple_music', url, false],
  ]) {
    const result = score(expected, {
      ...resolved,
      links: [...resolved.links, { provider, url: href }],
    });
    expect(result).toMatchObject({ outcome: 'correct', crossProvider });
  }
  expect(metrics([score(expected, resolved)]).p95_existing_ms).toBeNull();
  expect(score(expected, { error: { apiCode: 'TIMEOUT' } }, 17).reliable).toBe(
    false
  );
});

it('never learns the expected code from the first creation or a later duplicate', () => {
  const expected = {
    kind: 'link',
    ...song,
    code: 'known',
    pageUrl: 'https://jov.ie/l/known',
  };
  const link = {
    ...expected,
    status: 'existing',
    providers: [{ key: 'spotify', url }],
  };
  expect(score(expected, link).outcome).toBe('correct');
  for (const status of ['created', ...Array(6).fill('existing')]) {
    expect(
      score(expected, {
        ...link,
        status,
        code: 'new',
        pageUrl: 'https://jov.ie/l/new',
      }).outcome
    ).toBe('duplicate');
  }
  expect(
    score(expected, { ...link, pageUrl: expected.pageUrl + '-copy' }).outcome
  ).toBe('duplicate');
  expect(score(track, link).outcome).not.toBe('correct');
});

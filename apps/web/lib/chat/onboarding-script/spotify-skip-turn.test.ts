import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import type { ScriptLine } from './script';
import {
  buildSpotifySkipTurn,
  historyShowsSpotifySkip,
  isNoneOfTheseEvent,
  isTypedSpotifySkip,
} from './spotify-skip-turn';

function userMessage(...parts: UIMessage['parts']): UIMessage {
  return { id: 'user-turn', role: 'user', parts };
}

const handleLine: ScriptLine = {
  key: 'handle:test',
  stepId: 'handle',
  variant: 'test',
  text: 'Your handle is @{handle}.',
};

describe('Spotify skip detection', () => {
  it('recognizes either skip signal in history', () => {
    expect(historyShowsSpotifySkip({}, null)).toBe(true);
    expect(historyShowsSpotifySkip(undefined, {})).toBe(true);
    expect(historyShowsSpotifySkip(undefined, null)).toBe(false);
  });

  it('recognizes only the artist picker dismissal event', () => {
    expect(
      isNoneOfTheseEvent({ onboardingEvent: 'artist_none_of_these' })
    ).toBe(true);
    expect(isNoneOfTheseEvent({ onboardingEvent: 'handle_confirmed' })).toBe(
      false
    );
    expect(isNoneOfTheseEvent(null)).toBe(false);
  });

  it('accepts a typed skip split across text parts at an open picker', () => {
    const message = userMessage(
      { type: 'text', text: '  Continue without ' },
      { type: 'step-start' },
      { type: 'text', text: 'SPOTIFY!  ' }
    );

    expect(isTypedSpotifySkip(true, message)).toBe(true);
    expect(isTypedSpotifySkip(false, message)).toBe(false);
  });

  it.each(['Spotify Skip', 'skip to the next song', ''])(
    'does not treat %j as a skip request',
    text => {
      expect(
        isTypedSpotifySkip(true, userMessage({ type: 'text', text }))
      ).toBe(false);
    }
  );

  it('requires a message even when the picker is open', () => {
    expect(isTypedSpotifySkip(true, null)).toBe(false);
  });
});

describe('buildSpotifySkipTurn', () => {
  it.each([
    { queryHint: 'Artist Name', expectedQuery: 'Artist Name' },
    { queryHint: '', expectedQuery: null },
  ])(
    'advances to the handle card with query $queryHint',
    ({ queryHint, expectedQuery }) => {
      const turn = buildSpotifySkipTurn({
        pick: step => {
          expect(step).toBe('handle');
          return handleLine;
        },
        handle: 'artist',
        queryHint,
      });

      expect(turn.line).toBe(handleLine);
      expect(turn.text).toBe('Your handle is @artist.');
      expect(turn.guardedStep).toBe('handle');
      expect(turn.toolEvents).toEqual([
        {
          toolName: 'searchSpotifyArtist',
          input: { query: expectedQuery },
          output: expect.objectContaining({
            action: 'spotify_skipped',
            query: expectedQuery,
          }),
        },
        {
          toolName: 'checkHandle',
          input: { handle: 'artist' },
          output: expect.objectContaining({
            action: 'check_handle',
            handle: 'artist',
          }),
        },
      ]);
    }
  );
});

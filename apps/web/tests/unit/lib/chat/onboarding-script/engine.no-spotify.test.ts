import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
// No DB in unit tests — loadScriptBank degrades to code seeds.
vi.mock('@/lib/db', () => ({
  db: {
    select: () => {
      throw new Error('no db in unit tests');
    },
  },
}));
vi.mock('@/lib/spotify', () => ({
  getSpotifyArtist: vi.fn(),
  buildSpotifyArtistUrl: (id: string) =>
    `https://open.spotify.com/artist/${id}`,
}));

import {
  decideFallbackTurn,
  handleFromArtistName,
} from '@/lib/chat/onboarding-script/engine';
import { keepAuthTurnAfterHandleConfirmed } from '@/lib/chat/onboarding-script/handle-confirm-turn';
import { pickLine } from '@/lib/chat/onboarding-script/script';
import { ONBOARDING_WIDGET_EVENTS } from '@/lib/chat/onboarding-script/widget-events';
import { createOnboardingTurnState } from '@/lib/chat/tools/onboarding-tool-impls';
import { validateUsername } from '@/lib/validation/username';
import {
  assistantMessage as assistant,
  messagesThroughArtistConfirm as baseThroughArtist,
  HANDLE_CONFIRMED_PART as HANDLE_CONFIRMED,
  ONBOARDING_SCRIPT_TEST_SESSION as SESSION,
  SOCIAL_ATTACHED_PART as SOCIAL_ATTACHED,
  turnStateFor as stateFor,
  userMessage as user,
} from './onboarding-script-test-fixtures';

describe('no-Spotify setup path (JOV-17919)', () => {
  it('never suggests a reserved or invalid handle', () => {
    for (const name of ['', 'Artist', 'Admin', '!!!', '21']) {
      const handle = handleFromArtistName(name, 'session-1');
      expect(validateUsername(handle).isValid).toBe(true);
    }
    expect(handleFromArtistName('Artist')).toBe('artistmusic');
    expect(handleFromArtistName('', 'session-1')).toMatch(/^artist\d{4}$/);
    expect(handleFromArtistName('', 'session-1')).toBe(
      handleFromArtistName('', 'session-1')
    );
  });

  it('keeps a synthetic identity exact instead of suggesting a derivative', () => {
    expect(handleFromArtistName('Test Artist')).toBe('testartist');
  });

  it('suggests a usable handle when Continue Without Spotify has no name to go on', async () => {
    const messages = [
      user('hey'),
      assistant('Pick your artist below.', [
        {
          toolName: 'searchSpotifyArtist',
          output: { action: 'open_artist_picker', query: null },
        },
      ]),
      user('Continue Without Spotify', {
        onboardingEvent: ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE,
      }),
    ];
    const turn = await decideFallbackTurn({
      uiMessages: messages,
      state: stateFor(messages),
    });
    const handle = String(turn.toolEvents[1]?.output.handle);
    expect(handle).not.toBe('artist');
    expect(validateUsername(handle).isValid).toBe(true);
  });

  it('never asks a signed-in visitor to sign up on the waitlist line', async () => {
    const messages = [
      ...baseThroughArtist(),
      assistant('Handle locked.', [HANDLE_CONFIRMED, SOCIAL_ATTACHED]),
      user('around 20k on instagram'),
    ];
    const state = createOnboardingTurnState({
      sessionId: SESSION,
      turnCount: messages.filter(m => m.role === 'user').length,
      accessControlled: true,
      messages,
    });
    state.signedIn = true;
    const turn = await decideFallbackTurn({ uiMessages: messages, state });

    expect(turn.line.stepId).toBe('waitlist_signed_in');
    expect(turn.text.toLowerCase()).not.toContain('sign up');
  });

  it('confirms a no-Spotify handle for a signed-in artist without a sign-up line', () => {
    const state = createOnboardingTurnState({
      sessionId: SESSION,
      turnCount: 3,
      accessControlled: true,
    });
    state.signedIn = true;
    const turn = keepAuthTurnAfterHandleConfirmed(
      'dogfoodtestartist',
      state,
      step => pickLine(step, SESSION)
    );

    expect(turn.line.stepId).toBe('waitlist_signed_in');
    expect(turn.text.toLowerCase()).not.toContain('sign up');
  });
});

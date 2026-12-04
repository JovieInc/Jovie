import 'server-only';
import { isOnboardingRoleAnswer } from './classifier';
import type { FallbackTurn } from './engine';
import { renderLine, type ScriptLine, type ScriptStepId } from './script';
import { isIncompleteAdvanceMessage } from './widget-events';

/** Choose the first role prompt or an artist picker without treating a role as a name. */
export function buildArtistSearchTurn(input: {
  readonly pick: (stepId: ScriptStepId) => ScriptLine;
  readonly turnCount: number;
  readonly latestText: string;
  readonly hasArtistPicker: boolean;
  readonly openPickerQuery?: string;
}): FallbackTurn {
  const { pick, turnCount, latestText, hasArtistPicker, openPickerQuery } =
    input;
  const roleAnswer = !hasArtistPicker && isOnboardingRoleAnswer(latestText);
  if (turnCount <= 1 && openPickerQuery === undefined && !roleAnswer) {
    const line = pick('greet');
    return {
      line,
      text: renderLine(line, {}),
      toolEvents: [],
      guardedStep: 'role',
    };
  }

  // Prefill from the visitor's name, never a category or an incomplete ack.
  const rawQuery = openPickerQuery ?? latestText.slice(0, 50);
  const query =
    roleAnswer || isIncompleteAdvanceMessage(rawQuery) ? '' : rawQuery;
  const line = pick('get_artist');
  return {
    line,
    text: renderLine(line, {}),
    toolEvents: [
      {
        toolName: 'searchSpotifyArtist',
        input: { query },
        output: {
          action: 'open_artist_picker',
          query: query || null,
          summary: 'Pick the matching Spotify artist.',
        },
      },
    ],
    guardedStep: 'artist_search',
  };
}

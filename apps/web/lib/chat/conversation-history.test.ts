import type { UIMessage } from 'ai';
import { convertToModelMessages } from 'ai';
import { describe, expect, it } from 'vitest';
import {
  restoreEarlierTurns,
  SAVED_HISTORY_MAX_CHARS,
  savedRowsToHistory,
} from './conversation-history';

const message = (
  id: string,
  role: 'user' | 'assistant',
  text: string
): UIMessage => ({ id, role, parts: [{ type: 'text', text }] });

const ids = (messages: readonly UIMessage[]) => messages.map(m => m.id);

const saved = [
  message('s1', 'user', 'hey'),
  message('s2', 'assistant', 'Plan the week, or pitch the single?'),
];

describe('restoreEarlierTurns', () => {
  it.each(['yes', 'the second one', 'do it'])(
    'puts the question back in front of a bare "%s"',
    reply => {
      const turns = restoreEarlierTurns({
        saved,
        sent: [message('c1', 'user', reply)],
      });
      expect(ids(turns)).toEqual(['s1', 's2', 'c1']);
    }
  );

  it('adds nothing when the browser still holds the whole chat', () => {
    const sent = [
      message('c1', 'user', 'hey'),
      message('c2', 'assistant', 'Plan the week, or pitch the single?'),
      message('c3', 'user', 'yes'),
    ];
    expect(ids(restoreEarlierTurns({ saved, sent }))).toEqual(ids(sent));
  });

  it('restores only the turns the browser lost', () => {
    const longer = [
      ...saved,
      message('s3', 'user', 'yes'),
      message('s4', 'assistant', 'Done. Pitch it too?'),
    ];
    const sent = [
      message('c3', 'user', 'yes'),
      message('c4', 'assistant', 'Done. Pitch it too?'),
      message('c5', 'user', 'yes'),
    ];
    expect(ids(restoreEarlierTurns({ saved: longer, sent }))).toEqual([
      's1',
      's2',
      'c3',
      'c4',
      'c5',
    ]);
  });

  it('keeps saved turns when a held message was never saved', () => {
    const sent = [
      message('c2', 'user', 'this one failed to send'),
      message('c3', 'user', 'yes'),
    ];
    expect(ids(restoreEarlierTurns({ saved, sent }))).toEqual([
      's1',
      's2',
      'c2',
      'c3',
    ]);
  });

  it('starts a new chat with only what was sent', () => {
    const sent = [message('c1', 'user', 'hey')];
    expect(restoreEarlierTurns({ saved: [], sent })).toEqual(sent);
  });
});

describe('savedRowsToHistory', () => {
  const row = (id: string, turnId: string, content: string) => ({
    id,
    role: 'user',
    content,
    turnId,
  });

  it('leaves out the turn being answered', () => {
    const history = savedRowsToHistory(
      [row('a', 't1', 'hey'), row('b', 't2', 'yes')],
      't2'
    );
    expect(ids(history)).toEqual(['a']);
  });

  it('replays finished tool results and drops unfinished calls', async () => {
    const event = {
      schemaVersion: 2 as const,
      toolName: 'findPlaylists',
      input: {},
      uiHint: 'status' as const,
    };
    const history = savedRowsToHistory(
      [
        {
          id: 'a',
          role: 'assistant',
          content: 'Two fit.',
          turnId: 't1',
          toolCalls: [
            {
              ...event,
              toolCallId: 'done',
              state: 'succeeded' as const,
              output: { playlists: ['Night Drive', 'Late Set'] },
            },
            { ...event, toolCallId: 'open', state: 'running' as const },
          ],
        },
      ],
      't2'
    );
    const replayed = JSON.stringify(await convertToModelMessages(history));
    expect(replayed).toContain('Late Set');
    expect(replayed).not.toContain('"open"');
  });

  it('keeps the newest rows when a chat outgrows the budget', () => {
    const big = 'x'.repeat(SAVED_HISTORY_MAX_CHARS - 10);
    const history = savedRowsToHistory(
      [row('old', 't1', big), row('new', 't2', 'a longer newest line')],
      't3'
    );
    expect(ids(history)).toEqual(['new']);
  });
});

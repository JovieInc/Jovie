import { describe, expect, it } from 'vitest';
import { withoutSupersededFailures } from '@/lib/chat/superseded-tool-events';
import type { PersistedToolEvent } from '@/lib/chat/tool-events';

function call(
  toolCallId: string,
  state: PersistedToolEvent['state'],
  input?: Record<string, unknown>,
  toolName = 'generateReleasePitch'
): PersistedToolEvent {
  return {
    schemaVersion: 2,
    toolCallId,
    toolName,
    state,
    input,
    uiHint: 'status',
  };
}
const ids = (events: readonly PersistedToolEvent[]) =>
  withoutSupersededFailures(events).map(event => event.toolCallId);

describe('withoutSupersededFailures', () => {
  it('shows one failure when the retry failed too', () => {
    const input = { releaseTitle: 'Neon Sky' };
    expect(
      ids([
        call('a', 'failed', input),
        call('b', 'failed', { ...input, instructions: 'No dashes' }),
      ])
    ).toEqual(['b']);
  });

  it('drops the failure once the retry runs or works', () => {
    expect(ids([call('a', 'failed'), call('b', 'running')])).toEqual(['b']);
    expect(ids([call('a', 'failed'), call('b', 'succeeded')])).toEqual(['b']);
  });

  it('keeps a failure about another song, another tool or a later step', () => {
    const events = [
      call('a', 'failed', { releaseTitle: 'Neon Sky' }),
      call('b', 'succeeded', { releaseTitle: 'Glass Weather' }),
      call('c', 'failed', undefined, 'inspectSource'),
      call('d', 'succeeded', { releaseTitle: 'Glass Weather' }),
      call('e', 'failed', { releaseTitle: 'Glass Weather' }),
    ];
    expect(ids(events)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

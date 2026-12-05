import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
// Eve's own harness compaction. Eve 0.72.1 re-truncated an already capped tool
// result on every compaction, which nested escapes and broke prompt caching;
// we patched it until Eve 1.6.0 made the cap idempotent upstream.
import { compactMessages } from '../node_modules/eve/dist/src/harness/compaction/engine.js';

const big = (seed: number) => ({
  type: 'json' as const,
  value: { data: `${seed}`.padEnd(10_000, 'x') },
});

function exchange(i: number): ModelMessage[] {
  return [
    { role: 'user', content: `question ${i}` },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: `c${i}`,
          toolName: 'web_fetch',
          input: {},
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: `c${i}`,
          toolName: 'web_fetch',
          output: big(i),
        },
      ],
    },
    { role: 'assistant', content: `answer ${i}` },
  ];
}

const config = {
  recentWindowSize: 10,
  target: 15_000,
  threshold: 30_000,
  thresholdPercent: 0.5,
};

// A fixed summary keeps the run offline: no model call, same bytes each time.
const summarize = async () =>
  'Earlier turns: the user asked questions and the agent fetched pages.';

function toolResult(messages: ModelMessage[], id: string) {
  return messages.find(
    message =>
      message.role === 'tool' &&
      JSON.stringify(message).includes(`"toolCallId":"${id}"`)
  );
}

describe('stable prompt prefix across compactions (summer-config#109)', () => {
  it('re-compacting keeps an already capped tool result byte-identical', async () => {
    const history = Array.from({ length: 14 }, (_, i) => exchange(i)).flat();
    const turnN = await compactMessages(
      history,
      config as never,
      summarize as never
    );
    // Turn N+1 appends one more exchange and compacts again.
    const turnN1 = await compactMessages(
      [...turnN.messages, ...exchange(14)],
      config as never,
      summarize as never
    );
    const before = toolResult(turnN.messages, 'c13');
    expect(before).toBeDefined();
    expect(toolResult(turnN1.messages, 'c13')).toEqual(before);
    // The cap ran once: one marker, and no escaped copy of an earlier cap.
    const text = JSON.stringify(before);
    expect(text.split('[Truncated by eve').length).toBe(2);
    expect(text).not.toContain('\\\\"[Truncated by eve');
  });
});

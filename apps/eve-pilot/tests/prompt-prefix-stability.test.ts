import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
// Eve's own harness compaction. Eve 0.72.1 re-truncated an already capped tool
// result on every compaction, which nested escapes and broke prompt caching;
// we patched it until Eve 1.6.0 made the cap idempotent upstream. Eve 1.31.0
// moved the engine, requires `estimate`, and now caps oversized tool results
// in the summary prompt. Re-compaction must still leave that cap idempotent.
import {
  type CompactionBudget,
  type CompactionSummarizer,
  compactMessages,
} from '../node_modules/eve/dist/src/execution/compaction/strategies/default-engine.js';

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

const estimate = (messages: readonly ModelMessage[]) =>
  messages.reduce(
    (sum, message) => sum + Math.ceil(JSON.stringify(message).length / 4),
    0
  );

const config: CompactionBudget = {
  estimate,
  recentWindowSize: 10,
  target: 15_000,
  threshold: 30_000,
};

function markerCount(text: string) {
  return text.split('[Truncated by eve').length - 1;
}

describe('stable prompt prefix across compactions (summer-config#109)', () => {
  it('re-compacting keeps an already capped tool result from nesting escapes', async () => {
    const summaryInputs: string[] = [];
    const summarize: CompactionSummarizer = async ({ messages }) => {
      summaryInputs.push(JSON.stringify(messages));
      return 'Earlier turns: the user asked questions and the agent fetched pages.';
    };

    const history = Array.from({ length: 14 }, (_, i) => exchange(i)).flat();
    const turnN = await compactMessages(history, config, summarize);
    // Re-compacting the already compacted history is the path that used to
    // nest escapes around an earlier cap.
    const capped = await compactMessages(turnN.messages, config, summarize);
    const again = await compactMessages(capped.messages, config, summarize);
    await compactMessages(
      [...again.messages, ...exchange(14)],
      config,
      summarize
    );

    expect(summaryInputs.length).toBeGreaterThanOrEqual(3);
    expect(markerCount(summaryInputs[0] ?? '')).toBe(13);
    for (const input of summaryInputs) {
      expect(input).not.toContain('\\"[Truncated by eve');
      expect(input).not.toContain('\\\\"[Truncated by eve');
    }
    // Later passes may cap the remaining current-turn result once, never twice.
    for (const input of summaryInputs.slice(1)) {
      expect(markerCount(input)).toBeLessThanOrEqual(1);
    }
  });
});

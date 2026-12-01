import { describe, expect, it } from 'vitest';

import {
  createFallbackSummerSpeaker,
  needsDurableWork,
  selectsDurableSpeaker,
} from './summer-fast-speaker';
import type { SummerSpeakEvent, SummerSpeaker } from './summer-transport';

const sse = (events: [string, object][]) =>
  new Response(
    events
      .map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`)
      .join(''),
    { status: 200, headers: { 'content-type': 'text/event-stream' } }
  );

const eve: SummerSpeaker = {
  id: 'summer',
  runtime: 'eve',
  async *speak() {
    yield { type: 'text-delta', text: 'from eve' };
  },
};

async function collect(
  speaker: SummerSpeaker,
  userText: string,
  history: readonly { role: 'user' | 'assistant'; text: string }[] = []
) {
  const out: SummerSpeakEvent[] = [];
  for await (const event of speaker.speak({ userText, history }))
    out.push(event);
  return out;
}

describe('founder durable-work routing', () => {
  it.each([
    'take exactly one issue',
    'Summer, please take exactly one issue through Done',
    'please finish the issue',
    'Could you ship the fix?',
    'Look at the queue and take exactly one issue',
    'Thanks. Now finish that issue.',
    'Please dispatch one issue',
    'Could you please ship the fix?',
    'Would you please take exactly one issue through Done?',
    'please, take exactly one issue',
    'Look at the queue, take exactly one issue',
    'Look at the queue; take exactly one issue',
  ])('routes an authorized founder ask to Eve: %s', async userText => {
    let called = 0;
    const speaker = createFallbackSummerSpeaker({
      eve,
      fetchChat: async () => {
        called++;
        return sse([['delta', { text: 'fast' }]]);
      },
      actorAuthorized: true,
    });
    expect(await collect(speaker, userText)).toEqual([
      { type: 'text-delta', text: 'from eve' },
    ]);
    expect(called).toBe(0);
    expect(selectsDurableSpeaker({ userText, history: [] }, true)).toBe(true);
  });

  it('routes a follow-up and a replay of the same ask to Eve', async () => {
    const speaker = createFallbackSummerSpeaker({
      eve,
      fetchChat: async () => sse([['delta', { text: 'fast' }]]),
      actorAuthorized: true,
    });
    const history = [
      {
        role: 'user' as const,
        text: 'Summer, please take exactly one issue through Done',
      },
      { role: 'assistant' as const, text: 'Which issue?' },
    ];
    expect(await collect(speaker, 'yes, do that', history)).toEqual([
      { type: 'text-delta', text: 'from eve' },
    ]);
    expect(await collect(speaker, 'replay that', history)).toEqual([
      { type: 'text-delta', text: 'from eve' },
    ]);
    expect(await collect(speaker, 'take exactly one issue')).toEqual([
      { type: 'text-delta', text: 'from eve' },
    ]);
  });

  it.each(['ok what is the queue depth', 'again, how is shipping'])(
    'keeps a new question after a durable turn on the fast speaker: %s',
    async userText => {
      let called = 0;
      const speaker = createFallbackSummerSpeaker({
        eve,
        fetchChat: async () => {
          called++;
          return sse([
            ['delta', { text: 'fast' }],
            ['done', { requestId: 'chat_3', route: 'chat', model: 'm' }],
          ]);
        },
        actorAuthorized: true,
      });
      const history = [
        {
          role: 'user' as const,
          text: 'Summer, please take exactly one issue through Done',
        },
      ];
      expect(await collect(speaker, userText, history)).toEqual([
        { type: 'text-delta', text: 'fast' },
        {
          type: 'ack',
          ack: {
            requestId: 'chat_3',
            route: 'chat',
            model: 'm',
            ttftMs: null,
            totalMs: null,
          },
        },
      ]);
      expect(called).toBe(1);
      expect(selectsDurableSpeaker({ userText, history }, true)).toBe(false);
    }
  );

  it.each([
    'how is shipping',
    'what is the queue depth',
    'update me on the roadmap',
    'Can you tell me whether we should take an issue?',
    'He wrote "take exactly one issue" in the note',
    "The ticket says 'please ship the fix' and nothing else",
    'yes',
    'Can you take a look at the queue?',
    'please take stock of the queue',
    'please finish the thought',
  ])(
    'keeps informational and quoted text on the fast speaker: %s',
    async userText => {
      let called = 0;
      const speaker = createFallbackSummerSpeaker({
        eve,
        fetchChat: async () => {
          called++;
          return sse([
            ['delta', { text: 'fast' }],
            ['done', { requestId: 'chat_1', route: 'chat', model: 'm' }],
          ]);
        },
        actorAuthorized: true,
      });
      expect(await collect(speaker, userText)).toEqual([
        { type: 'text-delta', text: 'fast' },
        {
          type: 'ack',
          ack: {
            requestId: 'chat_1',
            route: 'chat',
            model: 'm',
            ttftMs: null,
            totalMs: null,
          },
        },
      ]);
      expect(called).toBe(1);
      expect(needsDurableWork(userText)).toBe(false);
    }
  );

  it('keeps an unauthorized actor on the fast speaker', async () => {
    let called = 0;
    const speaker = createFallbackSummerSpeaker({
      eve,
      fetchChat: async () => {
        called++;
        return sse([
          ['delta', { text: 'read-only' }],
          ['done', { requestId: 'chat_2', route: 'chat', model: 'm' }],
        ]);
      },
    });
    const userText = 'Summer, please take exactly one issue through Done';
    expect(await collect(speaker, userText)).toEqual([
      { type: 'text-delta', text: 'read-only' },
      {
        type: 'ack',
        ack: {
          requestId: 'chat_2',
          route: 'chat',
          model: 'm',
          ttftMs: null,
          totalMs: null,
        },
      },
    ]);
    expect(called).toBe(1);
    expect(selectsDurableSpeaker({ userText, history: [] }, false)).toBe(false);
    expect(needsDurableWork(userText)).toBe(true);
  });
});

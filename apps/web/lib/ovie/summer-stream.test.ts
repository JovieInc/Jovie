import { readUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const captureErrorMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/lib/error-tracking', () => ({ captureError: captureErrorMock }));
const fileRepairMock = vi.hoisted(() => vi.fn(async () => 'filed' as const));
vi.mock('@/lib/ovie/summer-turn-repair', () => ({
  fileSummerTurnRepair: fileRepairMock,
}));

import { encodeToolEvents } from '@/lib/chat/tool-events';
import { createOvieTurnTiming } from './chat-timing';
import { MemoryOperatingStore } from './mcp/store';
import { summerFailureText } from './summer-failure';
import {
  appendSummerTurn,
  CURRENT_SUMMER_SESSION_ID,
  loadCurrentSummerSession,
} from './summer-session';
import { createSummerAssistantStreamResponse } from './summer-stream';
import { runOvieSummerTurn, type SummerTurnEvent } from './summer-transport';

async function readTurn(
  events: SummerTurnEvent[]
): Promise<{ message: UIMessage; errorText?: string }> {
  const response = await createSummerAssistantStreamResponse({
    events: (async function* () {
      yield* events;
    })(),
    requestId: 'tool-only-stream',
    corsHeaders: {},
  });
  const chunks: UIMessageChunk[] = (await response.text())
    .split('\n')
    .filter(line => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map(line => JSON.parse(line.slice(6)));
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  let message: UIMessage | undefined;
  let errorText: string | undefined;
  try {
    for await (const next of readUIMessageStream({
      stream,
      onError: error => {
        errorText = error instanceof Error ? error.message : String(error);
      },
      terminateOnError: true,
    })) {
      message = next;
    }
  } catch (error) {
    errorText ??= error instanceof Error ? error.message : String(error);
  }
  expect(message).toBeDefined();
  return { message: message!, errorText };
}

describe('Summer UI message stream', () => {
  beforeEach(() => captureErrorMock.mockClear());

  it('reports a failed founder turn to error tracking with its hop (no silent P0)', async () => {
    await readTurn([
      { type: 'state', state: 'unknown', hop: 'summer_deployment_unverified' },
    ]);
    expect(captureErrorMock).toHaveBeenCalledWith(
      'Summer founder turn failed',
      expect.objectContaining({
        message: 'summer_turn_failed:summer_deployment_unverified',
      }),
      expect.objectContaining({
        feature: 'ovie-summer',
        hop: 'summer_deployment_unverified',
      })
    );
    expect(fileRepairMock).toHaveBeenCalledWith(
      expect.objectContaining({ hop: 'summer_deployment_unverified' })
    );
  });

  it.each(['unknown', 'unavailable', 'failure'] as const)(
    'makes a textless Summer %s outcome visible without changing persistence',
    async state => {
      const store = new MemoryOperatingStore();
      const events: SummerTurnEvent[] = [];
      for await (const event of runOvieSummerTurn({
        store,
        receipts: [],
        userText: 'Existing failed turn fixture',
        clientTurnId: `textless-${state}`,
        speaker: {
          id: 'summer',
          runtime: 'eve',
          async *speak() {
            yield { type: 'error', state };
          },
        },
      })) {
        events.push(event);
      }
      const { message, errorText } = await readTurn(events);
      const hop =
        state === 'failure' ? 'summer_turn_failed' : 'summer_unreachable';
      // A textless failure is a real stream error that names the hop, not a
      // fake assistant reply, so the client restores the composer and Retry.
      expect(errorText).toBe(summerFailureText(hop));
      expect(message.parts.filter(part => part.type === 'text')).toEqual([]);
      expect(message.metadata).toMatchObject({
        summerState: state === 'failure' ? 'failure' : 'unavailable',
        // A recorded failure replays on its id; an unrecorded one is re-read.
        summerFailure: {
          hop,
          retry: state === 'failure' ? 'new-turn' : 'same-turn',
        },
      });
      // A display diagnostic is not a Summer answer or a new durable receipt.
      const session = await loadCurrentSummerSession(store);
      if (state === 'failure') {
        expect(session?.turns).toHaveLength(1);
        expect(session?.turns[0]).toMatchObject({
          state: 'failure',
          assistantText: '',
        });
      } else {
        expect(session?.turns).toHaveLength(0);
      }
    }
  );

  it('uses the pending recovery notice as the retryable error message', async () => {
    const notice = 'Summer is still reconciling this turn. Retry in a moment.';
    const { message, errorText } = await readTurn([
      { type: 'notice', text: notice, code: 'summer_turn_pending' },
      { type: 'state', state: 'unknown' },
      { type: 'state', state: 'unavailable' },
    ]);
    // The notice becomes the error text, not an assistant bubble, so no
    // dead-end "do not resend" content is rendered or persisted as an answer.
    expect(errorText).toBe(notice);
    expect(message.parts.filter(part => part.type === 'text')).toEqual([]);
    expect(message.metadata).toMatchObject({
      summerFailure: { hop: 'summer_unreachable', retry: 'same-turn' },
    });
  });

  it('persists Summer admission.code on UI failure metadata', async () => {
    const store = new MemoryOperatingStore();
    const events: SummerTurnEvent[] = [];
    for await (const event of runOvieSummerTurn({
      store,
      receipts: [],
      userText: 'Take exactly one issue',
      clientTurnId: 'admission-code-turn',
      speaker: {
        id: 'summer',
        runtime: 'eve',
        async *speak() {
          yield {
            type: 'error',
            state: 'unavailable',
            hop: 'summer_admission_rejected',
            admissionCode: 'continuation_history_required',
          };
        },
      },
    })) {
      events.push(event);
    }
    const { message } = await readTurn(events);
    expect(message.metadata).toMatchObject({
      summerFailure: {
        hop: 'summer_admission_rejected',
        retry: 'same-turn',
        admissionCode: 'continuation_history_required',
      },
    });
  });

  it('names a pending result hop and keeps Retry on the same unrecorded turn', async () => {
    const store = new MemoryOperatingStore();
    const events: SummerTurnEvent[] = [];
    for await (const event of runOvieSummerTurn({
      store,
      receipts: [],
      userText: 'What shipped today?',
      clientTurnId: 'pending-turn',
      speaker: {
        id: 'summer',
        runtime: 'eve',
        async *speak() {
          yield {
            type: 'error',
            state: 'unknown',
            hop: 'summer_result_pending',
          };
        },
      },
    })) {
      events.push(event);
    }
    const { message, errorText } = await readTurn(events);
    expect(errorText).toBe(summerFailureText('summer_result_pending'));
    expect(message.parts.filter(part => part.type === 'text')).toEqual([]);
    expect(message.metadata).toMatchObject({
      summerFailure: { hop: 'summer_result_pending', retry: 'same-turn' },
    });
    expect((await loadCurrentSummerSession(store))?.turns ?? []).toHaveLength(
      0
    );
  });

  it('re-speaks a persisted empty failed turn on same-id retry so it can reconcile', async () => {
    const store = new MemoryOperatingStore();
    await appendSummerTurn(store, {
      clientTurnId: 'persisted-failure',
      userText: 'Existing failed turn fixture',
      assistantText: '',
      eveWorkId: null,
      eveAcks: [],
      correlationId: 'eve-none:persisted-failure',
      state: 'failure',
      toolReceipt: null,
      createdAt: '2026-09-20T15:50:00.000Z',
    });
    let calls = 0;
    const events: SummerTurnEvent[] = [];
    for await (const event of runOvieSummerTurn({
      store,
      receipts: [],
      userText: 'Existing failed turn fixture',
      clientTurnId: 'persisted-failure',
      speaker: {
        id: 'summer',
        runtime: 'eve',
        async *speak() {
          calls += 1;
          yield { type: 'text-delta', text: 'Recovered answer.' };
        },
      },
    })) {
      events.push(event);
    }
    const { message, errorText } = await readTurn(events);
    expect(errorText).toBeUndefined();
    expect(message.parts.filter(part => part.type === 'text')).toEqual([
      expect.objectContaining({ text: 'Recovered answer.' }),
    ]);
    expect(calls).toBe(1);
    // The retried turn replaces the recorded dead-end failure.
    const session = await loadCurrentSummerSession(store);
    expect(session?.turns).toHaveLength(1);
    expect(session?.turns[0]).toMatchObject({
      clientTurnId: 'persisted-failure',
      state: 'completed',
      assistantText: 'Recovered answer.',
    });
  });

  it('does not hide an unknown outcome behind whitespace or overwrite its binding', async () => {
    const { message, errorText } = await readTurn([
      {
        type: 'binding',
        binding: {
          eveWorkId: 'work-fixture',
          eveAcks: [],
          summerSessionId: CURRENT_SUMMER_SESSION_ID,
          correlationId: 'work-fixture:turn-fixture',
          speaker: 'summer',
        },
      },
      { type: 'text-delta', text: '  ' },
      { type: 'text-delta', text: '' },
      { type: 'state', state: 'unknown' },
      { type: 'state', state: 'unavailable' },
    ]);
    expect(errorText).toBe(summerFailureText('summer_unreachable'));
    expect(message.parts.filter(part => part.type === 'text')).toEqual([
      expect.objectContaining({ text: '  ' }),
    ]);
    expect(message.metadata).toMatchObject({
      eveWorkId: 'work-fixture',
      summerSession: CURRENT_SUMMER_SESSION_ID,
      correlationId: 'work-fixture:turn-fixture',
      summerSpeaker: 'summer',
      summerState: 'unavailable',
    });
  });

  it.each(['canceled', 'completed'] as const)(
    'does not fabricate an unavailable notice for a %s turn',
    async state => {
      const { message, errorText } = await readTurn([{ type: 'state', state }]);
      expect(errorText).toBeUndefined();
      expect(message.parts.filter(part => part.type === 'text')).toEqual([]);
    }
  );

  it('surfaces a blocked tool status as a retryable error when there is no renderable receipt', async () => {
    const { message, errorText } = await readTurn([
      { type: 'state', state: 'failed_tool' },
    ]);
    expect(errorText).toBe(summerFailureText('summer_turn_failed'));
    expect(message.parts.filter(part => part.type === 'text')).toEqual([]);
    expect(message.metadata).toMatchObject({
      summerFailure: { hop: 'summer_turn_failed', retry: 'new-turn' },
    });
  });

  it.each([true, false])('renders a tool-only receipt with ok=%s', async ok => {
    const receipt = {
      tool: 'get_org_state' as const,
      ok,
      receiptId: 'safe-tool-receipt',
      summary: ok
        ? 'Organization state read.'
        : 'Organization state unavailable.',
    };
    const { message, errorText } = await readTurn([
      { type: 'tool', receipt },
      { type: 'state', state: ok ? 'completed' : 'failed_tool' },
    ]);
    expect(errorText).toBeUndefined();
    // ChatMessage uses this same adapter to select its renderable tool parts.
    expect(encodeToolEvents(message.parts)).toEqual([
      expect.objectContaining({
        toolCallId: receipt.receiptId,
        toolName: receipt.tool,
        state: ok ? 'succeeded' : 'failed',
        summary: receipt.summary,
      }),
    ]);
    expect(message.metadata).toMatchObject({ toolReceipt: receipt });
    expect(message.parts.filter(part => part.type === 'text')).toEqual([]);
  });

  it('passes a valid ops card through to the tool output and drops invalid data', async () => {
    const card = {
      schema: 'summer.ops-card.v1',
      kind: 'shipping',
      title: 'Shipping lanes',
      state: 'fresh',
      observedAt: '2026-09-27T09:00:00.000Z',
      facts: [{ label: 'Merge queue', value: '3' }],
      series: { label: 'Live counts', points: [{ label: 'Queued', value: 3 }] },
    };
    const withCard = await readTurn([
      {
        type: 'tool',
        receipt: {
          tool: 'inspect_kanban',
          ok: true,
          receiptId: 'kanban-card',
          summary: 'Shipping state read.',
          data: card,
        },
      },
      { type: 'state', state: 'completed' },
    ]);
    const [cardEvent] = encodeToolEvents(withCard.message.parts) ?? [];
    expect(cardEvent).toMatchObject({
      toolName: 'inspect_kanban',
      state: 'succeeded',
    });
    expect(cardEvent?.output?.card).toEqual(card);

    const withBadData = await readTurn([
      {
        type: 'tool',
        receipt: {
          tool: 'inspect_kanban',
          ok: true,
          receiptId: 'kanban-bad',
          summary: 'Shipping state read.',
          data: { schema: 'not-a-card' },
        },
      },
      { type: 'state', state: 'completed' },
    ]);
    const [badEvent] = encodeToolEvents(withBadData.message.parts) ?? [];
    expect(badEvent?.output?.card).toBeUndefined();
  });

  it('preserves Summer text alongside exactly one tool receipt', async () => {
    const { message } = await readTurn([
      { type: 'text-delta', text: 'Summer response.' },
      {
        type: 'tool',
        receipt: {
          tool: 'get_org_state',
          ok: true,
          receiptId: 'receipt-with-text',
          summary: 'Organization state read.',
        },
      },
    ]);
    expect(message.parts.filter(part => part.type === 'text')).toEqual([
      expect.objectContaining({ text: 'Summer response.' }),
    ]);
    expect(encodeToolEvents(message.parts)).toHaveLength(1);
  });
});

describe('Summer fast-path progress and acknowledgement mapping', () => {
  async function raw(events: SummerTurnEvent[]) {
    const response = await createSummerAssistantStreamResponse({
      events: (async function* () {
        yield* events;
      })(),
      requestId: 'progress-stream',
      corsHeaders: {},
    });
    return response.text();
  }
  const ack = {
    requestId: 'chat_1',
    route: 'chat',
    model: 'zai/glm-5.3-flash',
    ttftMs: 700,
    totalMs: 900,
  };

  it('sends progress as transient data parts and the ack as message metadata', async () => {
    const text = await raw([
      {
        type: 'progress',
        progress: { kind: 'tool', name: 'spend', phase: 'start', ms: null },
      },
      { type: 'text-delta', text: 'Fine.' },
      { type: 'ack', ack },
      { type: 'state', state: 'completed' },
    ]);
    expect(text).toContain('"type":"data-summer-progress"');
    expect(text).toContain('"transient":true');
    expect(text).toContain('"summerAck"');
  });

  it('never shows an ack or progress that the speaker did not send', async () => {
    const text = await raw([
      { type: 'text-delta', text: 'Fine.' },
      { type: 'state', state: 'completed' },
    ]);
    expect(text).not.toContain('data-summer-progress');
    expect(text).not.toContain('summerAck');
  });

  it('flushes the first Summer delta before the source produces its next event', async () => {
    let releaseSecond: () => void = () => undefined;
    const gate = new Promise<void>(resolve => {
      releaseSecond = resolve;
    });
    const timing = createOvieTurnTiming();
    const response = await createSummerAssistantStreamResponse({
      events: (async function* () {
        yield { type: 'text-delta', text: 'first' } as const;
        await gate;
        yield { type: 'text-delta', text: 'second' } as const;
      })(),
      requestId: 'first-delta-flush',
      corsHeaders: {},
      timing,
    });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let seen = '';
    while (!seen.includes('data-ovie-timing')) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += decoder.decode(value);
    }
    // The gate is still closed: the delta was not held for later events.
    expect(seen).toContain('"delta":"first"');
    expect(seen).not.toContain('second');
    expect(seen.match(/data-ovie-timing/g)).toHaveLength(1);
    releaseSecond();
    while (!(await reader.read()).done) {
      // drain
    }
  });
});

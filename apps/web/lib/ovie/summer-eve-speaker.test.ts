import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/ovie/summer-shadow-client', () => ({
  fetchSummerShadow: vi.fn(),
}));
vi.mock('@/lib/ovie/summer-production-pin', () => ({
  resolveSummerEveCallerOrigin: vi.fn(async () => ({
    origin: 'https://summer.jov.ie',
    deploymentId: 'dpl_test',
  })),
  SummerPinInvalidError: class SummerPinInvalidError extends Error {
    readonly code = 'summer_pin_invalid';
  },
  logSummerBridgeEvent: vi.fn(),
}));

import { logSummerBridgeEvent } from '@/lib/ovie/summer-production-pin';
import { MemoryOperatingStore } from './mcp/store';
import { ovieSummerTurnId } from './summer-conversation';
import { createEveSummerSpeaker } from './summer-eve-speaker';
import {
  CURRENT_SUMMER_SESSION_ID,
  loadCurrentSummerSession,
  openCurrentSummerSession,
  SUMMER_SESSION_DECISION_ID,
} from './summer-session';
import { runOvieSummerTurn, type SummerSpeakInput } from './summer-transport';

const input: SummerSpeakInput = {
  clientTurnId: 'client_1',
  principalHash: 'a'.repeat(43),
  userText: 'Hello Summer',
  history: [],
};
const eventId = ovieSummerTurnId({
  conversationId: CURRENT_SUMMER_SESSION_ID,
  clientTurnId: 'client_1',
});
const result = {
  eventId,
  conversationId: 'summer-session-current',
  principalHash: input.principalHash,
  deploymentId: 'dpl_test',
  sessionId: 'ses_summer',
  turnId: 'turn_1',
  responseText: 'Hello Tim, Summer Jovi here.',
  status: 'completed',
  nextStartIndex: 7,
  model: 'zai/glm-5.3-flash',
};
const fetchShadow =
  vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const eveResponse = (
  body: unknown,
  init?: Omit<ResponseInit, 'headers'> & { headers?: HeadersInit }
) =>
  Response.json(body, {
    ...init,
    headers: {
      'x-jovie-eve-deployment-id': 'dpl_test',
      ...init?.headers,
    },
  });
async function collect(value = input) {
  const events = [];
  for await (const e of createEveSummerSpeaker(fetchShadow).speak(value))
    events.push(e);
  return events;
}
beforeEach(() => {
  fetchShadow.mockReset();
  vi.mocked(logSummerBridgeEvent).mockClear();
  fetchShadow
    .mockResolvedValueOnce(
      eveResponse({ ok: true, accepted: { eventId } }, { status: 202 })
    )
    .mockResolvedValueOnce(eveResponse({ ok: true, result }));
});
afterEach(() => vi.unstubAllEnvs());
describe('Ovie speaks through durable Eve Summer', () => {
  it('delivers the matching terminal answer and receipt through canonical persistence', async () => {
    const store = new MemoryOperatingStore();
    const events = [];
    for await (const e of runOvieSummerTurn({
      store,
      speaker: createEveSummerSpeaker(fetchShadow),
      userText: input.userText,
      clientTurnId: input.clientTurnId,
      principalHash: input.principalHash,
      receipts: [],
    }))
      events.push(e);
    expect(events).toContainEqual({
      type: 'text-delta',
      text: result.responseText,
    });
    expect(events.at(-1)).toEqual({ type: 'state', state: 'completed' });
    expect((await loadCurrentSummerSession(store))?.turns[0]).toMatchObject({
      assistantText: result.responseText,
      eveReceipt: { eventId, sessionId: 'ses_summer', turnId: 'turn_1' },
    });
    const replay = [];
    for await (const e of runOvieSummerTurn({
      store,
      speaker: createEveSummerSpeaker(fetchShadow),
      userText: input.userText,
      clientTurnId: input.clientTurnId,
      principalHash: input.principalHash,
      receipts: [],
    }))
      replay.push(e);
    expect(replay).toContainEqual({ type: 'state', state: 'recovery' });
    expect(fetchShadow).toHaveBeenCalledTimes(2);
  });
  it('pins continuation to the prior receipt and sends bounded continuationHistory', async () => {
    await collect({
      ...input,
      previousEveEventId: 'previous',
      previousEveSessionId: 'ses_summer',
      history: [
        { role: 'user', text: 'older' },
        { role: 'assistant', text: 'kept' },
      ],
    });
    const posted = JSON.parse(
      String(fetchShadow.mock.calls[0]?.[1]?.body)
    ) as Record<string, unknown>;
    expect(posted).toMatchObject({
      previousEventId: 'previous',
      principalHash: input.principalHash,
      deploymentId: 'dpl_test',
      // Chain pin forbids reimporting migration history.
      history: [],
      // Retired native sessions require this for rollover admission.
      continuationHistory: [
        { role: 'user', text: 'older' },
        { role: 'assistant', text: 'kept' },
      ],
    });
    expect(posted).not.toHaveProperty('canonicalTailRecovery');
    expect(fetchShadow.mock.calls[0]?.[1]?.headers).toBeUndefined();
    expect(fetchShadow.mock.calls[1]?.[1]?.headers).toMatchObject({
      'x-jovie-summer-principal-hash': input.principalHash,
      'x-jovie-summer-deployment-id': 'dpl_test',
    });
  });
  it('bounds continuationHistory to the same ingress limits as migration history', async () => {
    await collect({
      ...input,
      previousEveEventId: 'previous',
      previousEveSessionId: 'ses_summer',
      history: Array.from({ length: 220 }, (_, index) => ({
        role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
        text: `cont-${index}-${'x'.repeat(500)}`,
      })),
    });
    const posted = JSON.parse(String(fetchShadow.mock.calls[0]?.[1]?.body)) as {
      history: unknown[];
      continuationHistory: { text: string }[];
    };
    expect(posted.history).toEqual([]);
    expect(posted.continuationHistory.length).toBeLessThanOrEqual(200);
    expect(
      new TextEncoder().encode(JSON.stringify(posted.continuationHistory))
        .byteLength
    ).toBeLessThanOrEqual(20 * 1024);
    expect(posted.continuationHistory.at(-1)?.text).toContain('cont-219-');
  });
  it('injects cached company state without a provider read in Eve', async () => {
    const readCompanyState = vi.fn(async () => ({
      snapshot: {
        schema: 'jovie.summer-company-state/v1',
        revision: 'r1',
        generatedAt: new Date().toISOString(),
        shipping: { rollingRatePerDay: { value: 3 } },
        activeConstraint: 'funnel:onboarding_starts',
      },
      cache: { hit: true, readPathUpstreamCalls: 0 },
    }));
    const speaker = createEveSummerSpeaker(
      fetchShadow,
      readCompanyState as never
    );
    for await (const _event of speaker.speak(input)) {
      // Drain the complete turn.
    }
    const posted = JSON.parse(
      String(fetchShadow.mock.calls[0]?.[1]?.body)
    ) as Record<string, unknown>;
    expect(readCompanyState).toHaveBeenCalledOnce();
    expect(posted.companyState).toMatchObject({
      revision: 'r1',
      activeConstraint: 'funnel:onboarding_starts',
      cache: { hit: true, readPathUpstreamCalls: 0 },
    });
  });
  it('bounds the one-time legacy history import to Eve ingress limits', async () => {
    await collect({
      ...input,
      canonicalTailRecovery: true,
      history: Array.from({ length: 220 }, (_, index) => ({
        role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
        text: `legacy-${index}-${'x'.repeat(500)}`,
      })),
    });
    const posted = JSON.parse(String(fetchShadow.mock.calls[0]?.[1]?.body)) as {
      canonicalTailRecovery?: boolean;
      history: { text: string }[];
    };
    expect(posted.canonicalTailRecovery).toBe(true);
    expect(posted.history.length).toBeLessThanOrEqual(200);
    expect(
      new TextEncoder().encode(JSON.stringify(posted.history)).byteLength
    ).toBeLessThanOrEqual(20 * 1024);
    expect(posted.history.at(-1)?.text).toContain('legacy-219-');
  });
  it('fails closed while reading an oversized chunked Eve response', async () => {
    fetchShadow.mockReset().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('x'.repeat(129 * 1024))
            );
            controller.close();
          },
        }),
        { headers: { 'x-jovie-eve-deployment-id': 'dpl_test' } }
      )
    );
    expect(await collect()).toEqual([
      { type: 'error', state: 'unknown', hop: 'summer_admission_rejected' },
    ]);
    expect(fetchShadow).toHaveBeenCalledOnce();
  });
  it('does not call a header-less 5xx a deployment mismatch', async () => {
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(new Response('{"ok":false}', { status: 503 }));
    expect(await collect()).toEqual([
      { type: 'error', state: 'unknown', hop: 'summer_unreachable' },
    ]);
  });
  it('rejects a response from a different Eve deployment', async () => {
    fetchShadow.mockReset().mockResolvedValueOnce(
      new Response('{}', {
        headers: { 'x-jovie-eve-deployment-id': 'dpl_other' },
      })
    );
    expect(await collect()).toEqual([
      { type: 'error', state: 'unknown', hop: 'summer_deployment_unverified' },
    ]);
    expect(fetchShadow).toHaveBeenCalledOnce();
  });
  it('fails closed on wrong event, principal, deployment, session, model, or malformed terminal response', async () => {
    for (const bad of [
      { ...result, eventId: 'wrong' },
      { ...result, principalHash: 'b'.repeat(43) },
      { ...result, deploymentId: 'dpl_other' },
      { ...result, deploymentId: undefined },
      { ...result, sessionId: 'ses_wrong' },
      { ...result, model: 'not a gateway model' },
      {},
    ]) {
      fetchShadow
        .mockReset()
        .mockResolvedValueOnce(eveResponse({ ok: true }))
        .mockResolvedValueOnce(eveResponse({ result: bad }));
      const events = await collect({
        ...input,
        previousEveSessionId: 'ses_summer',
      });
      expect(events).toEqual([
        { type: 'error', state: 'unknown', hop: 'summer_result_unverified' },
      ]);
    }
  });
  it('surfaces budget exhaustion with reset time and never invokes another provider', async () => {
    fetchShadow.mockReset().mockResolvedValueOnce(
      eveResponse(
        {
          code: 'daily_turn_budget_exhausted',
          resetAt: '2026-09-06T00:00:00Z',
          checkpoint: {
            eventId,
            conversationId: 'summer-session-current',
            principalHash: input.principalHash,
            deploymentId: 'dpl_test',
            sessionId: null,
            nextStartIndex: 0,
            status: 'rejected_budget',
          },
        },
        { status: 429 }
      )
    );
    expect(await collect()).toEqual([
      {
        type: 'checkpoint',
        checkpoint: {
          eventId,
          conversationId: 'summer-session-current',
          principalHash: input.principalHash,
          deploymentId: 'dpl_test',
          sessionId: null,
          nextStartIndex: 0,
          status: 'rejected_budget',
        },
      },
      {
        type: 'notice',
        text: "Summer's daily conversation allowance is used up. It resets at 2026-09-06T00:00:00Z.",
        code: 'daily_turn_budget_exhausted',
      },
      {
        type: 'error',
        state: 'unavailable',
        hop: 'summer_budget_exhausted',
        admissionCode: 'daily_turn_budget_exhausted',
      },
    ]);
    expect(fetchShadow).toHaveBeenCalledOnce();
    expect(logSummerBridgeEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'summer_turn_error',
        hop: 'summer_budget_exhausted',
        admissionCode: 'daily_turn_budget_exhausted',
        status: 429,
      })
    );
  });
  it('rejects budget checkpoints from another principal or deployment', async () => {
    for (const binding of [
      { principalHash: 'b'.repeat(43), deploymentId: 'dpl_test' },
      { principalHash: input.principalHash, deploymentId: 'dpl_other' },
    ]) {
      fetchShadow.mockReset().mockResolvedValueOnce(
        eveResponse(
          {
            code: 'daily_turn_budget_exhausted',
            resetAt: '2026-09-06T00:00:00Z',
            checkpoint: {
              eventId,
              conversationId: 'summer-session-current',
              ...binding,
              sessionId: null,
              nextStartIndex: 0,
              status: 'rejected_budget',
            },
          },
          { status: 429 }
        )
      );
      expect(await collect()).toEqual([
        { type: 'error', state: 'unknown', hop: 'summer_admission_rejected' },
      ]);
      expect(fetchShadow).toHaveBeenCalledOnce();
    }
  });
  it('accepts the answer from whichever gateway model Summer ran', async () => {
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(eveResponse({ ok: true }))
      .mockResolvedValueOnce(
        eveResponse({
          result: { ...result, model: 'anthropic/claude-sonnet-5' },
        })
      );
    expect((await collect()).at(-1)).toEqual({
      type: 'text-delta',
      text: result.responseText,
    });
  });
  it.each(['dispatch_abandoned', 'event_conflict'])(
    'records a permanently rejected %s event so Retry sends a new turn',
    async code => {
      fetchShadow
        .mockReset()
        .mockResolvedValueOnce(eveResponse({ code }, { status: 410 }));
      expect(await collect()).toEqual([
        {
          type: 'error',
          state: 'failure',
          hop: 'summer_admission_rejected',
          admissionCode: code,
        },
      ]);
      expect(logSummerBridgeEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'summer_turn_error',
          hop: 'summer_admission_rejected',
          admissionCode: code,
        })
      );
    }
  );
  it('surfaces continuation_history_required on 409 without retrying the event', async () => {
    vi.mocked(logSummerBridgeEvent).mockClear();
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(
        eveResponse(
          { code: 'continuation_history_required', blockingEventId: null },
          { status: 409 }
        )
      );
    expect(await collect()).toEqual([
      {
        type: 'error',
        state: 'unavailable',
        hop: 'summer_admission_rejected',
        admissionCode: 'continuation_history_required',
      },
    ]);
    expect(fetchShadow).toHaveBeenCalledOnce();
    expect(logSummerBridgeEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'summer_turn_error',
        eventId,
        stage: 'admission',
        hop: 'summer_admission_rejected',
        cause: 'continuation_history_required',
        admissionCode: 'continuation_history_required',
        status: 409,
      })
    );
  });
  it('keeps failed and uncertain results explicit', async () => {
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(eveResponse({ ok: true }))
      .mockResolvedValueOnce(
        eveResponse({
          result: { ...result, status: 'failed', responseText: '' },
        })
      );
    expect((await collect()).at(-1)).toEqual({
      type: 'error',
      state: 'failure',
      hop: 'summer_turn_failed',
    });
    fetchShadow.mockReset().mockRejectedValue(new Error('timeout'));
    expect(await collect()).toEqual([
      { type: 'error', state: 'unknown', hop: 'summer_unreachable' },
    ]);
  });
  it('reconciles an uncertain POST through the durable result endpoint without redispatch', async () => {
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(
        eveResponse(
          { code: 'conversation_persistence_or_dispatch_unknown' },
          { status: 503 }
        )
      )
      .mockResolvedValueOnce(eveResponse({ result }));
    expect(await collect()).toContainEqual({
      type: 'text-delta',
      text: result.responseText,
    });
    expect(fetchShadow).toHaveBeenCalledTimes(2);
  });
  it('reconciles the canonical blocking event before dispatching the new event exactly once', async () => {
    const blockingEventId = 'sum_000000000000000000000099';
    const blockingResult = {
      ...result,
      eventId: blockingEventId,
      sessionId: 'wrun_41M1T54S1W0GK7DWT5YNZKMSDZ',
      turnId: 'turn_blocking',
      responseText: 'Earlier turn completed.',
    };
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(
        eveResponse(
          {
            code: 'conversation_busy',
            blockingEvent: {
              eventId: blockingEventId,
              deploymentId: 'dpl_test',
            },
          },
          { status: 409 }
        )
      )
      .mockResolvedValueOnce(eveResponse({ result: blockingResult }))
      .mockResolvedValueOnce(
        eveResponse({ ok: true, accepted: { eventId } }, { status: 202 })
      )
      .mockResolvedValueOnce(eveResponse({ result }));

    expect(await collect()).toContainEqual({
      type: 'text-delta',
      text: result.responseText,
    });
    expect(fetchShadow).toHaveBeenCalledTimes(4);
    expect(fetchShadow.mock.calls[0]?.[0]).toBe(
      '/ovie/v1/summer-shadow/conversation/events'
    );
    expect(fetchShadow.mock.calls[1]).toEqual([
      `/ovie/v1/summer-shadow/conversation/events/${blockingEventId}/result`,
      expect.objectContaining({
        headers: {
          'x-jovie-summer-principal-hash': input.principalHash,
          'x-jovie-summer-deployment-id': 'dpl_test',
        },
      }),
    ]);
    expect(fetchShadow.mock.calls[2]?.[0]).toBe(
      '/ovie/v1/summer-shadow/conversation/events'
    );
    expect(fetchShadow.mock.calls[2]?.[1]?.body).toBe(
      fetchShadow.mock.calls[0]?.[1]?.body
    );
  });
  it('rejects an unsupported blocking-result session identity without redispatch', async () => {
    const blockingEventId = 'sum_000000000000000000000099';
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(
        eveResponse(
          {
            code: 'conversation_busy',
            blockingEvent: {
              eventId: blockingEventId,
              deploymentId: 'dpl_test',
            },
          },
          { status: 409 }
        )
      )
      .mockResolvedValueOnce(
        eveResponse({
          result: {
            ...result,
            eventId: blockingEventId,
            sessionId: 'run_unknown',
          },
        })
      );

    expect(await collect()).toEqual([
      { type: 'error', state: 'unknown', hop: 'summer_admission_rejected' },
    ]);
    expect(fetchShadow).toHaveBeenCalledTimes(2);
  });
  it('surfaces a terminal notice without redispatch while the canonical blocker is pending', async () => {
    const blockingEventId = 'sum_000000000000000000000099';
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(
        eveResponse(
          {
            code: 'conversation_busy',
            blockingEvent: {
              eventId: blockingEventId,
              deploymentId: 'dpl_test',
            },
          },
          { status: 409 }
        )
      )
      .mockResolvedValueOnce(
        eveResponse(
          { code: 'turn_pending', eventId: blockingEventId },
          { status: 503 }
        )
      );

    expect(await collect()).toEqual([
      {
        type: 'notice',
        text: 'Summer is still finishing an earlier turn. This message was not sent; wait for that turn to finish, then retry.',
        code: 'summer_turn_pending',
      },
      { type: 'error', state: 'unknown', hop: 'summer_busy' },
    ]);
    expect(fetchShadow).toHaveBeenCalledTimes(2);
  });
  it('surfaces a terminal notice when a busy response cannot identify its blocker', async () => {
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(
        eveResponse({ code: 'conversation_busy' }, { status: 409 })
      );
    expect(await collect()).toEqual([
      {
        type: 'notice',
        text: 'Summer is still finishing an earlier turn. This message was not sent; wait for that turn to finish, then retry.',
        code: 'summer_turn_pending',
      },
      { type: 'error', state: 'unknown', hop: 'summer_busy' },
    ]);
    expect(fetchShadow).toHaveBeenCalledOnce();
  });
  it('renders an explicit pending receipt when the exact Eve marker is not visible yet', async () => {
    fetchShadow
      .mockReset()
      .mockResolvedValueOnce(
        eveResponse({ code: 'dispatch_unknown' }, { status: 503 })
      )
      .mockResolvedValueOnce(
        eveResponse({ code: 'turn_pending', eventId }, { status: 503 })
      );
    expect(await collect()).toEqual([
      {
        type: 'notice',
        text: 'Summer is still reconciling this turn. Retry this message in a moment; the same turn is recovered rather than duplicated.',
        code: 'summer_turn_pending',
      },
      { type: 'error', state: 'unknown', hop: 'summer_result_pending' },
    ]);
    expect(fetchShadow).toHaveBeenCalledTimes(2);
  });
  it('imports prior Mac history once without forking or discarding turns', async () => {
    const store = new MemoryOperatingStore();
    const session = await openCurrentSummerSession(store);
    const turn = {
      turnIndex: 1,
      clientTurnId: 'old',
      userText: 'Remember the launch',
      assistantText: 'Recorded',
      state: 'completed',
      eveWorkId: null,
      eveAcks: [],
      correlationId: 'old',
      toolReceipt: null,
      createdAt: new Date().toISOString(),
    };
    await store.putDecision({
      id: SUMMER_SESSION_DECISION_ID,
      kind: 'decision',
      decided: JSON.stringify({
        identity: { ...session.identity, runtime: 'mac' },
        turns: [turn],
      }),
      why: 'history',
      provenance: 'summer-session',
      createdAt: new Date().toISOString(),
    });
    const migrated = await openCurrentSummerSession(store);
    expect(migrated.identity).toMatchObject({
      runtime: 'eve',
      sessionId: CURRENT_SUMMER_SESSION_ID,
    });
    expect(migrated.turns).toEqual([turn]);
    expect(
      JSON.parse(
        (await store.getDecision(SUMMER_SESSION_DECISION_ID))?.decided ?? '{}'
      ).turns
    ).toEqual([turn]);
  });
  it('fails closed when canonical stored history is corrupt or migration cannot persist', async () => {
    const store = new MemoryOperatingStore();
    await store.putDecision({
      id: SUMMER_SESSION_DECISION_ID,
      kind: 'decision',
      decided: '{bad',
      why: 'history',
      provenance: 'summer-session',
      createdAt: new Date().toISOString(),
    });
    await expect(openCurrentSummerSession(store)).rejects.toThrow();
    expect((await store.getDecision(SUMMER_SESSION_DECISION_ID))?.decided).toBe(
      '{bad'
    );
  });
});

describe('Summer finite response body cancellation', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['admission', 'abort'],
    ['admission', 'deadline'],
    ['result', 'abort'],
    ['result', 'deadline'],
  ] as const)(
    'settles a stalled %s body on %s without resubmitting',
    async (stage, stop) => {
      vi.useFakeTimers();
      const abort = new AbortController();
      const canceled = vi.fn();
      const removeListener = vi.spyOn(abort.signal, 'removeEventListener');
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start(value) {
          controller = value;
        },
        cancel: canceled,
      });
      const stalled = new Response(body, {
        status: stage === 'admission' ? 202 : 200,
        headers: { 'x-jovie-eve-deployment-id': 'dpl_test' },
      });
      fetchShadow.mockReset();
      if (stage === 'result') {
        fetchShadow.mockResolvedValueOnce(
          eveResponse({ ok: true, accepted: { eventId } }, { status: 202 })
        );
      }
      fetchShadow.mockResolvedValueOnce(stalled);
      let settled = false;
      const pending = collect({ ...input, signal: abort.signal }).then(
        events => {
          settled = true;
          return events;
        }
      );
      try {
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toBe(false);
        if (stop === 'abort') abort.abort();
        await vi.advanceTimersByTimeAsync(stop === 'deadline' ? 45_000 : 0);
        expect(settled).toBe(true);
        expect(await pending).toEqual([
          {
            type: 'error',
            state: 'unknown',
            hop:
              stage === 'admission'
                ? 'summer_unreachable'
                : 'summer_result_unverified',
          },
        ]);
        expect(canceled).toHaveBeenCalledOnce();
        expect(body.locked).toBe(false);
        expect(removeListener).toHaveBeenCalledWith(
          'abort',
          expect.any(Function)
        );
        expect(fetchShadow).toHaveBeenCalledTimes(
          stage === 'admission' ? 1 : 2
        );
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        if (!settled) {
          controller.error(new Error('release stalled test fixture'));
          await pending;
        }
      }
    }
  );

  it('cleans up timers and listeners after a valid finite answer', async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const removeListener = vi.spyOn(abort.signal, 'removeEventListener');
    expect(await collect({ ...input, signal: abort.signal })).toContainEqual({
      type: 'text-delta',
      text: result.responseText,
    });
    expect(removeListener).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    abort.abort();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a declared oversized response without reading or retrying', async () => {
    vi.useFakeTimers();
    const canceled = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel: canceled });
    fetchShadow.mockReset().mockResolvedValueOnce(
      new Response(body, {
        status: 202,
        headers: {
          'x-jovie-eve-deployment-id': 'dpl_test',
          'content-length': String(128 * 1024 + 1),
        },
      })
    );
    expect(await collect()).toEqual([
      { type: 'error', state: 'unknown', hop: 'summer_admission_rejected' },
    ]);
    expect(canceled).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
    expect(fetchShadow).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});

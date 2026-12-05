import { beforeEach, describe, expect, it, vi } from 'vitest';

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
import { ovieSummerTurnId } from './summer-conversation';
import { createEveSummerSpeaker } from './summer-eve-speaker';
import { CURRENT_SUMMER_SESSION_ID } from './summer-session';
import type { SummerSpeakInput } from './summer-transport';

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

describe('Eve Summer continuationHistory and admission.code', () => {
  it('pins continuation and sends bounded continuationHistory', async () => {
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
      history: [],
      continuationHistory: [
        { role: 'user', text: 'older' },
        { role: 'assistant', text: 'kept' },
      ],
    });
    expect(posted).not.toHaveProperty('canonicalTailRecovery');
  });

  it('keeps one transcript copy inside the 32 KiB whole request', async () => {
    const text = 'x'.repeat(18 * 1024);
    const history = [{ role: 'user' as const, text }];
    await collect({ ...input, history });
    const posted = JSON.parse(String(fetchShadow.mock.calls[0]?.[1]?.body)) as {
      history: { text: string }[];
    };
    const encoded = new TextEncoder().encode(JSON.stringify(posted)).byteLength;
    const historyBytes = new TextEncoder().encode(
      JSON.stringify(posted.history)
    ).byteLength;
    expect(posted.history).toEqual(history);
    expect(posted).not.toHaveProperty('continuationHistory');
    expect(posted).not.toHaveProperty('canonicalTailRecovery');
    expect(encoded).toBeLessThanOrEqual(32 * 1024);
    expect(encoded + historyBytes).toBeGreaterThan(32 * 1024);

    fetchShadow.mockReset();
    fetchShadow
      .mockResolvedValueOnce(
        eveResponse({ ok: true, accepted: { eventId } }, { status: 202 })
      )
      .mockResolvedValueOnce(eveResponse({ ok: true, result }));
    await collect({
      ...input,
      canonicalTailRecovery: true,
      history,
    });
    const recovered = JSON.parse(
      String(fetchShadow.mock.calls[0]?.[1]?.body)
    ) as Record<string, unknown>;
    expect(recovered.history).toEqual(history);
    expect(recovered.canonicalTailRecovery).toBe(true);
    expect(recovered).not.toHaveProperty('continuationHistory');
    expect(
      new TextEncoder().encode(JSON.stringify(recovered)).byteLength
    ).toBeLessThanOrEqual(32 * 1024);
  });

  it('bounds continuationHistory to Eve ingress limits', async () => {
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
  });

  it('surfaces continuation_history_required on 409 without retrying', async () => {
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
        admissionCode: 'continuation_history_required',
        status: 409,
      })
    );
  });

  it.each(['dispatch_abandoned', 'event_conflict'])(
    'persists admission.code for permanently rejected %s',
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
          admissionCode: code,
        })
      );
    }
  );

  it('logs admission.code when the daily budget is exhausted', async () => {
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
    expect(await collect()).toContainEqual({
      type: 'error',
      state: 'unavailable',
      hop: 'summer_budget_exhausted',
      admissionCode: 'daily_turn_budget_exhausted',
    });
    expect(logSummerBridgeEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'summer_turn_error',
        admissionCode: 'daily_turn_budget_exhausted',
        status: 429,
      })
    );
  });
});

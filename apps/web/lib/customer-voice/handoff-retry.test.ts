import { describe, expect, it } from 'vitest';
import {
  ALERT_CALL_BUDGET_MS,
  beginHandoffAttempt,
  buildUnconfirmedDeliveryAlert,
  CLAIM_LEASE_MS,
  type HandoffCandidate,
  type HandoffClaim,
  type HandoffRetryState,
  pacificDay,
  runCustomerVoiceHandoffRetry,
  SUMMER_CALL_BUDGET_MS,
  type SummerHttpResult,
  settleCaptureAttempt,
  summerAcceptedStage,
  type UnconfirmedAlertEmail,
  type UnconfirmedAlertResult,
} from './handoff-retry';

const MESSAGE = 'SECRET-MESSAGE-BODY do not alert this';
const ADDRESS = 'secret-sender@example.com';
const BODY = JSON.stringify({
  schema: 'jovie.customer-voice/v1',
  id: 'row-1',
  text: MESSAGE,
});

function state(at: Date, attempts = 1): HandoffRetryState {
  return { ...beginHandoffAttempt(at, BODY), attempts };
}

function candidate(
  overrides: Partial<HandoffCandidate> & {
    readonly voice?: Partial<HandoffCandidate['customerVoice']>;
  } = {}
): HandoffCandidate {
  const { voice, ...rest } = overrides;
  return {
    id: 'row-1',
    source: 'customer_voice_chat',
    message: MESSAGE,
    replyTo: ADDRESS,
    capturedAt: '2026-12-22T18:00:00.000Z',
    ...rest,
    customerVoice: {
      handoffEligible: true,
      test: false,
      channel: 'chat',
      urgent: true,
      retry: state(new Date('2026-12-22T18:00:00.000Z')),
      ...voice,
    },
  };
}

function harness(initial: readonly HandoffCandidate[]) {
  const rows = structuredClone(initial) as HandoffCandidate[];
  const calls = {
    list: 0,
    claim: 0,
    summer: 0,
    alert: 0,
    bodies: [] as string[],
    emails: [] as UnconfirmedAlertEmail[],
  };
  let summerImpl = async (): Promise<SummerHttpResult> => ({
    httpOk: false,
    httpStatus: 500,
    result: null,
  });
  let alertImpl = async (): Promise<UnconfirmedAlertResult> => ({
    success: true,
    messageId: 'alert-1',
  });
  let hold: Promise<void> | null = null;
  let started: (() => void) | null = null;

  function row(id: string): HandoffCandidate {
    const found = rows.find(item => item.id === id);
    if (!found) throw new Error(`missing ${id}`);
    return found;
  }

  return {
    calls,
    rows,
    setSummer(impl: () => Promise<SummerHttpResult>) {
      summerImpl = impl;
    },
    setAlert(impl: () => Promise<UnconfirmedAlertResult>) {
      alertImpl = impl;
    },
    holdNextSummer() {
      let release!: () => void;
      let mark!: () => void;
      hold = new Promise(resolve => {
        release = resolve;
      });
      const ready = new Promise<void>(resolve => {
        mark = resolve;
      });
      started = mark;
      return { ready, release };
    },
    deps(now: Date, remainingMs = 60_000, isProduction = true) {
      return {
        now,
        remainingMs,
        isProduction,
        newToken: () => `claim-${calls.claim + 1}`,
        listCandidates: async () => {
          calls.list += 1;
          return structuredClone(rows);
        },
        claim: async (id: string, claim: HandoffClaim) => {
          calls.claim += 1;
          const current = row(id);
          const existing = current.customerVoice.retry?.claim;
          if (existing) {
            const age =
              Date.parse(claim.claimedAt) - Date.parse(existing.claimedAt);
            if (age >= 0 && age < CLAIM_LEASE_MS) return null;
          }
          const retry = current.customerVoice.retry
            ? { ...current.customerVoice.retry, claim }
            : { ...beginHandoffAttempt(now, ''), requestBody: '', claim };
          current.customerVoice = { ...current.customerVoice, retry };
          return structuredClone(current);
        },
        commit: async (id: string, token: string, retry: HandoffRetryState) => {
          const current = row(id);
          if (current.customerVoice.retry?.claim?.token !== token) return false;
          current.customerVoice = { ...current.customerVoice, retry };
          return true;
        },
        sendToSummer: async (body: string) => {
          calls.summer += 1;
          calls.bodies.push(body);
          const mark = started;
          const gate = hold;
          started = null;
          hold = null;
          mark?.();
          if (gate) await gate;
          return summerImpl();
        },
        sendAlert: async (email: UnconfirmedAlertEmail) => {
          calls.alert += 1;
          calls.emails.push(email);
          return alertImpl();
        },
      };
    },
  };
}

describe('customer voice handoff retry', () => {
  it('retries a failed handoff and then records success', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const store = harness([candidate()]);
    store.setSummer(async () => ({
      httpOk: false,
      httpStatus: 500,
      result: null,
    }));
    const failed = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 10 * 60 * 1000))
    );
    expect(failed).toMatchObject({
      action: 'resent',
      summerCalls: 1,
      alertCalls: 0,
    });
    expect(store.rows[0]?.customerVoice.retry?.acceptedStatus).toBeUndefined();

    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'pinged', pingedAt: '2026-12-22T18:11:00.000Z' },
    }));
    const accepted = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 20 * 60 * 1000))
    );
    expect(accepted).toMatchObject({
      action: 'accepted',
      reason: 'pinged',
      summerCalls: 1,
      alertCalls: 0,
    });
    expect(store.calls.bodies.every(body => body === BODY)).toBe(true);
    expect(store.rows[0]?.customerVoice.retry?.acceptedStatus).toBe('pinged');
  });

  it('treats a lost reply followed by replay as accepted and does not alert', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const store = harness([candidate()]);
    store.setSummer(async () => {
      throw new Error('socket hang up');
    });
    await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 10 * 60 * 1000))
    );
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'replay' },
    }));
    const replayed = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 20 * 60 * 1000))
    );
    expect(replayed).toMatchObject({
      action: 'accepted',
      reason: 'replay',
      alertCalls: 0,
    });
    const later = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 30 * 60 * 1000))
    );
    expect(later).toMatchObject({
      action: 'skipped',
      summerCalls: 0,
      alertCalls: 0,
    });
    expect(store.calls.summer).toBe(2);
    expect(store.calls.alert).toBe(0);
    expect(store.calls.bodies).toEqual([BODY, BODY]);
  });

  it('sends one alert after 3 failed resends and does not alert again', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const store = harness([candidate()]);
    store.setSummer(async () => ({
      httpOk: false,
      httpStatus: 503,
      result: null,
    }));
    for (const step of [1, 2]) {
      const receipt = await runCustomerVoiceHandoffRetry(
        store.deps(new Date(first.getTime() + step * 10 * 60 * 1000))
      );
      expect(receipt.action).toBe('resent');
      expect(receipt.alertCalls).toBe(0);
    }
    const exhausted = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 30 * 60 * 1000))
    );
    expect(exhausted).toMatchObject({
      action: 'alerted',
      reason: 'exhausted',
      summerCalls: 1,
      alertCalls: 1,
    });
    expect(store.calls.summer).toBe(3);
    expect(store.rows[0]?.customerVoice.retry?.alert.sentAt).toBe(
      '2026-12-22T18:30:00.000Z'
    );
    const again = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 40 * 60 * 1000))
    );
    expect(again).toMatchObject({ action: 'skipped', reason: 'none-due' });
    expect(store.calls.alert).toBe(1);
    expect(store.calls.summer).toBe(3);
  });

  it('retries an alert that did not succeed and marks it sent only after success', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const store = harness([
      candidate({
        voice: {
          retry: {
            ...state(first, 4),
            stopReason: 'exhausted',
          },
        },
      }),
    ]);
    store.setAlert(async () => ({
      success: false,
      error: 'paused: stream paused',
    }));
    const failed = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 40 * 60 * 1000))
    );
    expect(failed).toMatchObject({
      action: 'alert-failed',
      alertCalls: 1,
      summerCalls: 0,
    });
    expect(store.rows[0]?.customerVoice.retry?.alert.sentAt).toBeUndefined();

    store.setAlert(async () => ({ success: true, messageId: 'email-2' }));
    const sent = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 70 * 60 * 1000))
    );
    expect(sent.action).toBe('alerted');
    expect(store.rows[0]?.customerVoice.retry?.alert.sentAt).toBe(
      '2026-12-22T19:10:00.000Z'
    );
    expect(store.calls.emails).toHaveLength(2);
    expect(store.calls.emails[0]?.idempotencyKey).toBe(
      'customer-voice-unconfirmed:row-1'
    );
    expect(store.calls.emails[1]?.idempotencyKey).toBe(
      store.calls.emails[0]?.idempotencyKey
    );
  });

  it('lets only one of two overlapping runs send', async () => {
    const store = harness([candidate()]);
    const gate = store.holdNextSummer();
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'replay' },
    }));
    const first = runCustomerVoiceHandoffRetry(
      store.deps(new Date('2026-12-22T18:10:00.000Z'))
    );
    await gate.ready;
    const second = await runCustomerVoiceHandoffRetry(
      store.deps(new Date('2026-12-22T18:10:01.000Z'))
    );
    expect(second).toMatchObject({
      action: 'skipped',
      summerCalls: 0,
      alertCalls: 0,
    });
    expect(store.calls.summer).toBe(1);
    gate.release();
    await first;
    expect(store.calls.summer).toBe(1);
    expect(store.calls.alert).toBe(0);
  });

  it('alerts instead of resending after the Pacific day rolls', async () => {
    const first = new Date('2026-12-23T07:50:00.000Z');
    const later = new Date('2026-12-23T08:05:00.000Z');
    expect(pacificDay(first)).toBe('2026-12-22');
    expect(pacificDay(later)).toBe('2026-12-23');
    const store = harness([
      candidate({
        capturedAt: first.toISOString(),
        voice: { retry: state(first) },
      }),
    ]);
    const receipt = await runCustomerVoiceHandoffRetry(store.deps(later));
    expect(receipt).toMatchObject({
      action: 'alerted',
      reason: 'pacific_day',
      summerCalls: 0,
      alertCalls: 1,
    });
    expect(store.calls.summer).toBe(0);
  });

  it('stops and alerts when Summer reports a duplicate suppression', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const store = harness([candidate()]);
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'suppressed', code: 'duplicate' },
    }));
    const receipt = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 10 * 60 * 1000))
    );
    expect(receipt).toMatchObject({
      action: 'alerted',
      reason: 'duplicate',
      summerCalls: 1,
      alertCalls: 1,
    });
    const later = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 20 * 60 * 1000))
    );
    expect(later.action).toBe('skipped');
    expect(store.calls.summer).toBe(1);
    expect(store.calls.alert).toBe(1);

    const direct = settleCaptureAttempt(
      state(first),
      { httpOk: true, httpStatus: 200, result: { status: 'duplicate' } },
      new Date(first.getTime() + 10 * 60 * 1000)
    );
    expect(direct.accepted).toBe(false);
    expect(direct.retry.stopReason).toBe('duplicate');
    expect(summerAcceptedStage(direct)).toBeUndefined();
  });

  it('does not accept an unknown status on HTTP 200', async () => {
    const at = new Date('2026-12-22T18:10:00.000Z');
    const retry = state(new Date('2026-12-22T18:00:00.000Z'));
    const settled = settleCaptureAttempt(
      retry,
      { httpOk: true, httpStatus: 200, result: { status: 'queued' } },
      at
    );
    expect(settled.accepted).toBe(false);
    expect(summerAcceptedStage(settled)).toBeUndefined();
    expect(settled.error).toBe('summer-customer-voice-queued');
    expect(settled.retry.acceptedStatus).toBeUndefined();

    const store = harness([candidate()]);
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'queued' },
    }));
    const receipt = await runCustomerVoiceHandoffRetry(store.deps(at));
    expect(receipt.action).toBe('resent');
    expect(store.rows[0]?.customerVoice.retry?.acceptedStatus).toBeUndefined();
    expect(store.calls.alert).toBe(0);
  });

  it('does not resend a row saved before the handoff marker, including one Summer never accepted', async () => {
    const store = harness([
      candidate({
        id: 'old-unaccepted',
        voice: { handoffEligible: false, retry: null },
      }),
      candidate({
        id: 'old-accepted-looking',
        source: 'customer_voice_email',
        voice: { handoffEligible: false, retry: null },
      }),
    ]);
    const receipt = await runCustomerVoiceHandoffRetry(
      store.deps(new Date('2026-12-22T20:00:00.000Z'))
    );
    expect(receipt).toMatchObject({ action: 'skipped', reason: 'none-due' });
    expect(store.calls.claim).toBe(0);
    expect(store.calls.summer).toBe(0);
    expect(store.calls.alert).toBe(0);
  });

  it('does not resend a test row', async () => {
    const store = harness([
      candidate({ id: 'test-row', voice: { test: true } }),
    ]);
    const receipt = await runCustomerVoiceHandoffRetry(
      store.deps(new Date('2026-12-22T18:20:00.000Z'))
    );
    expect(receipt.reason).toBe('none-due');
    expect(store.calls.summer).toBe(0);
    expect(store.calls.alert).toBe(0);
  });

  it('resends a reused feedback row because the marker is on context, not source', async () => {
    const store = harness([
      candidate({
        id: 'reused',
        source: 'dashboard',
        voice: { channel: 'email' },
      }),
      candidate({
        id: 'source-without-marker',
        source: 'customer_voice_chat',
        voice: { handoffEligible: false, retry: null },
      }),
    ]);
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'digested' },
    }));
    const receipt = await runCustomerVoiceHandoffRetry(
      store.deps(new Date('2026-12-22T18:10:00.000Z'))
    );
    expect(receipt).toMatchObject({
      id: 'reused',
      action: 'accepted',
      reason: 'digested',
    });
    expect(store.calls.summer).toBe(1);
    expect(JSON.parse(store.calls.bodies[0] ?? '{}')).toMatchObject({
      id: 'row-1',
    });
  });

  it('does not call Summer when the remaining budget cannot fit a 45 second call', async () => {
    const store = harness([candidate()]);
    const receipt = await runCustomerVoiceHandoffRetry(
      store.deps(
        new Date('2026-12-22T18:10:00.000Z'),
        SUMMER_CALL_BUDGET_MS - 1
      )
    );
    expect(receipt).toMatchObject({
      action: 'skipped',
      reason: 'budget',
      summerCalls: 0,
    });
    expect(store.calls.claim).toBe(0);
    expect(store.calls.summer).toBe(0);
    expect(SUMMER_CALL_BUDGET_MS).toBe(45_000);
    expect(ALERT_CALL_BUDGET_MS).toBeLessThan(SUMMER_CALL_BUDGET_MS);
  });

  it('keeps the alert to the record, channel, time and urgency', () => {
    const email = buildUnconfirmedDeliveryAlert({
      id: 'row-1',
      channel: 'chat',
      at: '2026-12-22T18:00:00.000Z',
      urgent: true,
    });
    expect(email.subject).toBe('Customer message delivery unconfirmed');
    expect(email.text).toContain('Delivery is unconfirmed.');
    expect(email.text).toContain('Record: row-1.');
    expect(email.text).toContain('Channel: chat.');
    expect(email.text).toContain('Time: 2026-12-22T18:00:00.000Z.');
    expect(email.text).toContain('Urgency: urgent.');
    expect(email.text).not.toContain(MESSAGE);
    expect(email.text).not.toContain(ADDRESS);
    expect(email.html).not.toContain(MESSAGE);
    expect(email.idempotencyKey).toBe('customer-voice-unconfirmed:row-1');
    expect(Object.keys(email).sort()).toEqual([
      'html',
      'idempotencyKey',
      'subject',
      'text',
    ]);
    expect(email).not.toHaveProperty('to');
    expect(email).not.toHaveProperty('stream');
  });

  it('does not run outside production', async () => {
    const store = harness([candidate()]);
    const receipt = await runCustomerVoiceHandoffRetry(
      store.deps(new Date('2026-12-22T18:10:00.000Z'), 60_000, false)
    );
    expect(receipt.reason).toBe('not-production');
    expect(store.calls.list).toBe(0);
    expect(store.calls.summer).toBe(0);
  });
});

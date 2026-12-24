import { describe, expect, it } from 'vitest';
import {
  ALERT_CALL_BUDGET_MS,
  buildUnconfirmedReport,
  pacificDay,
  resendFitsPacificDay,
  SUMMER_CALL_BUDGET_MS,
  settleCaptureAttempt,
  summerAcceptedStage,
} from './handoff-retry';
import {
  ADDRESS,
  BODY,
  candidate,
  harness,
  MESSAGE,
  state,
} from './handoff-retry.test-support';
import { runCustomerVoiceHandoffRetry } from './handoff-retry-run';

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
      reportCalls: 0,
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
      reportCalls: 0,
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
      reportCalls: 0,
    });
    const later = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 30 * 60 * 1000))
    );
    expect(later).toMatchObject({
      action: 'skipped',
      summerCalls: 0,
      reportCalls: 0,
    });
    expect(store.calls.summer).toBe(2);
    expect(store.calls.report).toBe(0);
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
      expect(receipt.reportCalls).toBe(0);
    }
    const exhausted = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 30 * 60 * 1000))
    );
    expect(exhausted).toMatchObject({
      action: 'reported',
      reason: 'exhausted',
      summerCalls: 1,
      reportCalls: 1,
    });
    expect(store.calls.summer).toBe(3);
    expect(store.rows[0]?.customerVoice.retry?.alert.sentAt).toBe(
      '2026-12-22T18:30:00.000Z'
    );
    const again = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 40 * 60 * 1000))
    );
    expect(again).toMatchObject({ action: 'skipped', reason: 'none-due' });
    expect(store.calls.report).toBe(1);
    expect(store.calls.summer).toBe(3);
  });

  it('reports metadata only, and a thrown report stays eligible without another resend', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const rawError = `socket ${MESSAGE} ${ADDRESS}`;
    const summerText = `draft ${MESSAGE}`;
    const store = harness([candidate()]);
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: {
        status: 'suppressed',
        code: 'duplicate',
        reason: rawError,
        delivery: summerText,
      },
    }));
    store.setReport(async () => {
      throw new Error(`sentry ${MESSAGE}`);
    });
    const failed = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 10 * 60 * 1000))
    );
    expect(failed).toMatchObject({
      action: 'report-failed',
      reason: 'duplicate',
      summerCalls: 1,
      reportCalls: 1,
    });
    expect(store.calls.reports[0]).toEqual({
      id: 'row-1',
      channel: 'chat',
      urgent: true,
      reason: 'duplicate',
      attempts: 2,
      firstAttemptAt: first.toISOString(),
    });
    const blob = JSON.stringify(store.calls.reports);
    expect(blob).not.toContain(MESSAGE);
    expect(blob).not.toContain(ADDRESS);
    expect(blob).not.toContain(BODY);
    expect(blob).not.toContain(rawError);
    expect(blob).not.toContain(summerText);
    expect(store.rows[0]?.customerVoice.retry?.alert.sentAt).toBeUndefined();
    expect(store.rows[0]?.customerVoice.retry?.stopReason).toBe('duplicate');

    store.setReport(async () => undefined);
    const reported = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 20 * 60 * 1000))
    );
    expect(reported).toMatchObject({
      action: 'reported',
      summerCalls: 0,
      reportCalls: 1,
    });
    expect(store.calls.summer).toBe(1);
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
      reportCalls: 0,
    });
    expect(store.calls.summer).toBe(1);
    gate.release();
    await first;
    expect(store.calls.summer).toBe(1);
    expect(store.calls.report).toBe(0);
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
      action: 'reported',
      reason: 'pacific_day',
      summerCalls: 0,
      reportCalls: 1,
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
      action: 'reported',
      reason: 'duplicate',
      summerCalls: 1,
      reportCalls: 1,
    });
    const later = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 20 * 60 * 1000))
    );
    expect(later.action).toBe('skipped');
    expect(store.calls.summer).toBe(1);
    expect(store.calls.report).toBe(1);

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
    expect(store.calls.report).toBe(0);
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
    expect(store.calls.report).toBe(0);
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
    expect(store.calls.report).toBe(0);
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

  it('does not start a resend that can arrive after Pacific midnight', async () => {
    const first = new Date('2026-12-23T07:40:00.000Z');
    const tooClose = new Date('2026-12-23T07:59:20.000Z');
    const stillSafe = new Date('2026-12-23T07:58:00.000Z');
    expect(pacificDay(tooClose)).toBe('2026-12-22');
    expect(resendFitsPacificDay(tooClose, '2026-12-22')).toBe(false);
    expect(resendFitsPacificDay(stillSafe, '2026-12-22')).toBe(true);
    const store = harness([
      candidate({
        capturedAt: first.toISOString(),
        voice: { retry: state(first) },
      }),
    ]);
    const receipt = await runCustomerVoiceHandoffRetry(store.deps(tooClose));
    expect(receipt).toMatchObject({
      action: 'reported',
      reason: 'pacific_day',
      summerCalls: 0,
      reportCalls: 1,
    });
    expect(store.calls.summer).toBe(0);
  });

  it('stops after a replay when the acceptance save was lost', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const store = harness([candidate()]);
    store.failNextAcceptance();
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'pinged', pingedAt: '2026-12-22T18:11:00.000Z' },
    }));
    const lost = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 10 * 60 * 1000))
    );
    expect(lost.action).toBe('accepted');
    expect(store.rows[0]?.customerVoice.retry?.acceptedStatus).toBeUndefined();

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
      reportCalls: 0,
    });
    const later = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 30 * 60 * 1000))
    );
    expect(later.action).toBe('skipped');
    expect(store.calls.summer).toBe(2);
    expect(store.calls.report).toBe(0);
  });

  it('builds a report with only the six metadata fields', () => {
    const report = buildUnconfirmedReport({
      id: 'row-1',
      channel: 'chat',
      urgent: true,
      reason: 'exhausted',
      attempts: 4,
      firstAttemptAt: '2026-12-22T18:00:00.000Z',
    });
    expect(Object.keys(report).sort()).toEqual([
      'attempts',
      'channel',
      'firstAttemptAt',
      'id',
      'reason',
      'urgent',
    ]);
    expect(JSON.stringify(report)).not.toContain(MESSAGE);
    expect(JSON.stringify(report)).not.toContain(ADDRESS);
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

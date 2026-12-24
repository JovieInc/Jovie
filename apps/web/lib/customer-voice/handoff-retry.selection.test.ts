import { describe, expect, it } from 'vitest';
import { candidate, harness, state } from './handoff-retry.test-support';
import { runCustomerVoiceHandoffRetry } from './handoff-retry-run';

describe('customer voice handoff selection', () => {
  it('resends before a permanently failing alert', async () => {
    const first = new Date('2026-12-22T18:00:00.000Z');
    const store = harness([
      candidate({
        id: 'alert-row',
        capturedAt: '2026-12-22T17:00:00.000Z',
        voice: {
          retry: {
            ...state(new Date('2026-12-22T17:00:00.000Z')),
            stopReason: 'exhausted',
            lastAttemptAt: '2026-12-22T17:00:00.000Z',
          },
        },
      }),
      candidate({ id: 'resend-row', voice: { retry: state(first) } }),
    ]);
    store.setReport(async () => {
      throw new Error('sentry-down');
    });
    const receipt = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(first.getTime() + 20 * 60 * 1000))
    );
    expect(receipt).toMatchObject({
      action: 'resent',
      id: 'resend-row',
      summerCalls: 1,
      reportCalls: 0,
    });
    expect(store.calls.report).toBe(0);
  });

  it('moves a failed alert behind the next alert', async () => {
    const now = new Date('2026-12-22T20:00:00.000Z');
    const older = new Date('2026-12-22T08:00:00.000Z');
    const newer = new Date('2026-12-22T08:10:00.000Z');
    const store = harness([
      candidate({
        id: 'older-alert',
        capturedAt: older.toISOString(),
        voice: {
          retry: {
            ...state(older),
            stopReason: 'pacific_day',
            lastAttemptAt: older.toISOString(),
          },
        },
      }),
      candidate({
        id: 'newer-alert',
        capturedAt: newer.toISOString(),
        voice: {
          retry: {
            ...state(newer),
            stopReason: 'pacific_day',
            lastAttemptAt: newer.toISOString(),
          },
        },
      }),
    ]);
    store.setReport(async () => {
      throw new Error('sentry-down');
    });
    const first = await runCustomerVoiceHandoffRetry(store.deps(now));
    expect(first).toMatchObject({ action: 'report-failed', id: 'older-alert' });
    const second = await runCustomerVoiceHandoffRetry(
      store.deps(new Date(now.getTime() + 1000))
    );
    expect(second).toMatchObject({
      action: 'report-failed',
      id: 'newer-alert',
    });
  });

  it('records a pinged resend the same way as the first send', async () => {
    const acceptedAt = new Date('2026-12-22T18:20:00.000Z');
    const store = harness([candidate()]);
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: {
        status: 'pinged',
        pingedAt: '2026-12-22T18:11:00.000Z',
        code: 'summer-code',
        delivery: 'shadow',
      },
    }));
    const receipt = await runCustomerVoiceHandoffRetry(store.deps(acceptedAt));
    expect(receipt).toMatchObject({ action: 'accepted', reason: 'pinged' });
    expect(store.acceptances).toEqual([
      {
        code: 'summer-code',
        delivery: 'shadow',
        stages: {
          summer_accepted: acceptedAt.toISOString(),
          pinged: '2026-12-22T18:11:00.000Z',
        },
      },
    ]);
  });

  it('records a digested resend the same way as the first send', async () => {
    const acceptedAt = new Date('2026-12-22T18:20:00.000Z');
    const store = harness([candidate()]);
    store.setSummer(async () => ({
      httpOk: true,
      httpStatus: 200,
      result: { status: 'digested', code: 'summer-code', delivery: 'shadow' },
    }));
    await runCustomerVoiceHandoffRetry(store.deps(acceptedAt));
    expect(store.acceptances).toEqual([
      {
        code: 'summer-code',
        delivery: 'shadow',
        stages: {
          summer_accepted: acceptedAt.toISOString(),
          digested: acceptedAt.toISOString(),
        },
      },
    ]);
  });
});

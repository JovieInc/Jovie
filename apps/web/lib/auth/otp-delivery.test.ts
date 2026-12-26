import { expect, it, vi } from 'vitest';
import {
  deliverySummary,
  otpReceipt,
  reconcileRepair,
  stuckSignInAttempts,
} from './otp-delivery';

const id = 'f764fbbc-5094-4a39-82c2-f17a3cb9a512';
const start = Date.UTC(2026, 1, 1);
const request = { requestId: id, requestedAt: start };
const delivered = {
  ...request,
  deliveredAt: start + 3000,
  reportedAt: start + 3100,
};
it('opens one repair when reports disappear and requires actual recovery', async () => {
  let state = 'absent';
  const issue = vi.fn(async (action: string) => {
    if (action === 'read') return state;
    state = action;
    return state;
  });
  const missing = deliverySummary([request], start + 120001);
  expect(missing.failed).toBe(1);
  await reconcileRepair(missing, issue);
  await reconcileRepair(missing, issue);
  await reconcileRepair(deliverySummary([], start + 240000), issue);
  expect(issue.mock.calls.filter(([action]) => action === 'open')).toHaveLength(
    1
  );
  expect(state).toBe('open');
  await reconcileRepair(
    deliverySummary(
      [
        request,
        {
          ...delivered,
          requestedAt: start + 180000,
          deliveredAt: start + 182000,
          reportedAt: start + 182100,
        },
      ],
      start + 190000
    ),
    issue
  );
  expect(state).toBe('closed');
});
it('counts missing, late, delayed, failed sends and bounces without treating delay as delivery', () => {
  const result = deliverySummary(
    [
      request,
      { ...request, delayedAt: start + 5000 },
      { ...delivered, reportedAt: start + 150000 },
      { ...request, bouncedAt: start + 555 },
      { ...request, failed: true },
      delivered,
    ],
    start + 180000
  );
  expect(result).toMatchObject({
    failed: 5,
    delayed: 1,
    bounced: 1,
    delivered: 1,
    maxDeliveryMs: 3000,
  });
  expect(deliverySummary([request], start + 119999).failed).toBe(0);
});
it('restricts signed provider receipts to identifiers and timestamps', () => {
  const event = {
    type: 'email.delivered',
    created_at: new Date(start).toISOString(),
    data: {
      tags: { purpose: 'auth-otp', otp_request: id },
      email_id: 'message',
      to: ['private'],
      subject: 'sensitive',
    },
  };
  expect(otpReceipt(event)).toEqual({
    requestId: id,
    at: start,
    messageId: 'message',
  });
  expect(
    otpReceipt({ ...event, data: { ...event.data, tags: {} } })
  ).toBeNull();
});

it('does not alert again when an earlier attempt arrives after an account was already alerted', () => {
  const accountId = 'a3d35700-fb56-43c3-80d9-26464eba280b';
  const earlier = { ...request, accountId, failed: true };
  const alerted = {
    ...earlier,
    requestId: 'second-fixture',
    requestedAt: start + 1000,
    accountAlertedAt: start + 2000,
  };
  expect(stuckSignInAttempts([alerted, earlier], start + 3000)).toEqual([]);
});

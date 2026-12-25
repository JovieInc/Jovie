import { expect, it } from 'vitest';
import {
  assertNewAccount,
  waitForInboxOtp,
} from '../../e2e/utils/production-inbox-otp';

const requestedAtMs = Date.UTC(2026, 1, 1);
const email = 'signup+synthetic-canary-' + 'a'.repeat(20) + '@inbound.jov.ie';
const otp = '1'.repeat(6);
const date = new Date(requestedAtMs).toISOString();
const mail = {
  id: 'fixture',
  received_for: [email],
  to: [email],
  from: 'Jovie <notifications@send.jov.ie>',
  authentication: { dmarc: 'pass', dkim: 'pass' },
  created_at: date,
  headers: { date },
  text: 'Your Jovie verification code: ' + otp,
};
function receive(
  change: Record<string, unknown> = {},
  delay = 0,
  missing = false
) {
  let clock = requestedAtMs;
  return waitForInboxOtp({
    email,
    requestedAtMs,
    config: { token: 'fixture' },
    now: () => clock,
    sleep: async ms => {
      clock += ms;
    },
    fetchImpl: async url => {
      clock += delay;
      return Response.json(
        String(url).endsWith('fixture')
          ? { ...mail, ...change }
          : { data: missing ? [] : [mail] }
      );
    },
  });
}
it('reads a delivered body and verifies a fresh session', async () => {
  const result = await receive();
  expect(result.otp === otp).toBe(true);
  const expected = { email, requestedAtMs };
  assertNewAccount({ user: { email, createdAt: date } }, expected);
  expect(() =>
    assertNewAccount({ user: { email, createdAt: 0 } }, expected)
  ).toThrow();
});
it('goes red on lost or slow mail', async () => {
  await expect(receive({}, 0, true)).rejects.toThrow();
  await expect(receive({}, 70000)).rejects.toThrow();
});
it('rejects spoofing, ambiguous codes, stale dates and wrong envelopes', async () => {
  for (const change of [
    { from: 'wrong' },
    { authentication: { dmarc: 'fail', dkim: 'pass' } },
    { received_for: [] },
    { headers: { date: new Date(0).toISOString() } },
    { html: 'Verification code: ' + '2'.repeat(6) },
    { text: null },
  ]) {
    await expect(receive(change)).rejects.toThrow();
  }
});

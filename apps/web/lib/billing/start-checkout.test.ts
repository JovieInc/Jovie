import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkoutFailure, startCheckout } from './start-checkout';

const origin = 'https://jov.ie';
const url = 'https://checkout.stripe.com/c/pay';
const good = () => Response.json({ url });
const report = vi.fn();
const request = vi.fn<typeof fetch>();
const press = () =>
  startCheckout({ priceId: 'test' }, { request, origin, report });
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('recovers a lost answer at four seconds with an identical body and aborts the pending response', async () => {
  request
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(good());
  const result = press();
  await vi.advanceTimersByTimeAsync(3999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  const answer = await result;
  expect(answer.url).toBe(url);
  const [first, second] = request.mock.calls;
  expect(first[1]?.body).toEqual(second[1]?.body);
  expect(first[1]?.signal?.aborted).toBe(true);
  answer.slowRedirect();
  expect(report).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith({
    reason: 'recovered',
    elapsedMs: 4000,
    attemptId: expect.any(String),
  });
});

it.each([200, 409])(
  'keeps the first request alive when the other is pending or returns %i',
  async status => {
    const first = Promise.withResolvers<Response>();
    const second = Promise.withResolvers<Response>();
    request
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const result = press();
    await vi.advanceTimersByTimeAsync(4000);
    if (status === 409)
      second.resolve(
        Response.json({ code: 'idempotency_key_in_use' }, { status })
      );
    await vi.advanceTimersByTimeAsync(1);
    first.resolve(good());
    expect((await result).url).toBe(url);
    second.resolve(Response.json({ url: origin }));
    await vi.advanceTimersByTimeAsync(16000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledTimes(1);
  }
);

it.each([0, 502, 503, 504])('immediately recovers %i', async status => {
  if (status) request.mockResolvedValueOnce(new Response(null, { status }));
  else request.mockRejectedValueOnce(new Error('fetch failed'));
  request.mockResolvedValueOnce(good());
  expect((await press()).url).toBe(url);
  expect(request).toHaveBeenCalledTimes(2);
});
it.each([400, 401, 403, 409])(
  'never retries %i or exposes server text',
  async status => {
    request.mockResolvedValueOnce(
      Response.json({ error: 'signal fetch stack' }, { status })
    );
    await expect(press()).rejects.toMatchObject({
      status,
      message: checkoutFailure,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(1);
  }
);
it.each([
  'invalid',
  '{}',
  '{"url":"https://checkout.stripe.com.evil.test"}',
  '{"url":"http://billing.stripe.com"}',
])('rejects %s', async body => {
  request.mockImplementation(async () => new Response(body));
  await expect(press()).rejects.toThrow(checkoutFailure);
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({ reason: 'bad_answer' })
  );
});
it('bounds a completely stalled press and reports it once', async () => {
  request.mockImplementation(() => new Promise(() => {}));
  const result = expect(press()).rejects.toThrow(checkoutFailure);
  await vi.advanceTimersByTimeAsync(16000);
  await result;
  expect(request).toHaveBeenCalledTimes(2);
  expect(report).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ reason: 'timeout', elapsedMs: 16000 })
  );
});
it('uses keepalive when Beacon declines, without sending free text', async () => {
  const fallback = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal('navigator', { sendBeacon: vi.fn(() => false) });
  vi.stubGlobal('fetch', fallback);
  request.mockRejectedValue(new Error('signal timed out\n at fetch(stack)'));
  await expect(startCheckout({}, { origin, request })).rejects.toThrow(
    checkoutFailure
  );
  expect(fallback).toHaveBeenCalledExactlyOnceWith(
    '/api/stripe/checkout/client-failure',
    expect.objectContaining({ keepalive: true })
  );
  expect(fallback.mock.calls[0][1].body).not.toMatch(/signal|fetch|stack/);
});
it('accepts this site on its own address, but Stripe only over https', async () => {
  const local = 'http://127.0.0.1:4178';
  request.mockResolvedValueOnce(Response.json({ url: `${local}/billing` }));
  const answer = await startCheckout({}, { request, origin: local, report });
  expect(answer.url).toBe(`${local}/billing`);
  request.mockImplementation(async () =>
    Response.json({ url: 'http://checkout.stripe.com/c/pay' })
  );
  await expect(press()).rejects.toThrow(checkoutFailure);
});

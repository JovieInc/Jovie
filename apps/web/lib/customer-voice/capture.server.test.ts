import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureCustomerVoice } from './capture.server';

const mocks = vi.hoisted(() => ({
  fetchSummerShadow: vi.fn(),
  updateFeedback: vi.fn(async () => undefined),
  captureError: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    update: () => ({ set: () => ({ where: mocks.updateFeedback }) }),
  },
}));
vi.mock('@/lib/ovie/summer-shadow-client', () => ({
  fetchSummerShadow: mocks.fetchSummerShadow,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));

const input = {
  channel: 'feedback',
  text: 'Bonjour, I had a suggestion.\nThank you.',
  feedbackItemId: 'feedback-fixture',
  receivedAt: new Date('2026-11-01T14:00:00.000Z'),
} as const;

describe('customer voice delivery to Summer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchSummerShadow.mockResolvedValue(
      Response.json({ result: { status: 'digested' } })
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('signs the same serialized body it sends in production', async () => {
    const key = '*'.repeat(32);
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('SUMMER_CUSTOMER_VOICE_SIGNATURE_SECRET', key);
    const expectedBody = JSON.stringify({
      schema: 'jovie.customer-voice/v1',
      id: input.feedbackItemId,
      channel: 'feedback',
      receivedAt: input.receivedAt.toISOString(),
      text: input.text,
      who: 'Anonymous visitor',
      replyable: false,
      urgent: false,
      urgentReasons: [],
      test: false,
    });
    const digest = createHmac('sha256', key)
      .update(`jovie.customer-voice/v1\0${expectedBody}`)
      .digest('hex');

    await expect(captureCustomerVoice(input)).resolves.toEqual({
      id: input.feedbackItemId,
    });
    expect(mocks.fetchSummerShadow).toHaveBeenCalledExactlyOnceWith(
      '/ovie/v1/customer-voice/events',
      {
        method: 'POST',
        body: expectedBody,
        headers: { 'x-jovie-customer-voice-signature': `sha256=${digest}` },
      }
    );
    expect(mocks.captureError).not.toHaveBeenCalled();
  });

  it('persists preview feedback without sending it to Summer', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');

    await expect(captureCustomerVoice(input)).resolves.toEqual({
      id: input.feedbackItemId,
    });
    expect(mocks.updateFeedback).toHaveBeenCalledTimes(1);
    expect(mocks.fetchSummerShadow).not.toHaveBeenCalled();
  });

  it('does not treat an unknown 200 as accepted', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    mocks.fetchSummerShadow.mockResolvedValue(
      Response.json({ result: { status: 'queued' } })
    );

    await expect(captureCustomerVoice(input)).resolves.toBeNull();
    expect(mocks.fetchSummerShadow).toHaveBeenCalledOnce();
    expect(mocks.captureError).toHaveBeenCalledOnce();
  });

  it('still sends to Summer when the handoff marker write fails', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('SUMMER_CUSTOMER_VOICE_SIGNATURE_SECRET', '*'.repeat(32));
    mocks.updateFeedback
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('marker-write-failed'));

    await expect(captureCustomerVoice(input)).resolves.toEqual({
      id: input.feedbackItemId,
    });
    expect(mocks.fetchSummerShadow).toHaveBeenCalledOnce();
    expect(mocks.captureError).toHaveBeenCalledWith(
      'Customer voice handoff marker failed',
      expect.any(Error),
      { id: input.feedbackItemId }
    );
  });

  it('records a duplicate suppression without reporting a capture failure', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    mocks.fetchSummerShadow.mockResolvedValue(
      Response.json({ result: { status: 'suppressed', code: 'duplicate' } })
    );

    await expect(captureCustomerVoice(input)).resolves.toEqual({
      id: input.feedbackItemId,
    });
    expect(mocks.captureError).not.toHaveBeenCalled();
  });
});

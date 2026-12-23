import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockAddSuppression } = vi.hoisted(() => ({
  mockAddSuppression: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/email/campaigns/enrollment', () => ({
  stopEnrollmentsForEmail: vi.fn().mockResolvedValue(0),
}));
vi.mock('@/lib/notifications/reputation', () => ({
  getCreatorByMessageId: vi.fn().mockResolvedValue(null),
  recordBounce: vi.fn(),
  recordComplaint: vi.fn(),
  recordDelivery: vi.fn(),
}));
vi.mock('@/lib/notifications/suppression', () => ({
  addSuppression: mockAddSuppression,
  logDelivery: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { processBounceOrComplaint } from './event-effects';

describe('processBounceOrComplaint classifies bounces by the type Resend reports', () => {
  const THIRTY_DAYS_LATER = new Date('2026-12-22T23:41:13.000Z');

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-11-22T23:41:13.000Z'),
    });
    mockAddSuppression.mockReset().mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const GENERAL_BOUNCE =
    "The recipient's email provider sent a general bounce message. You might be able to send a message to the same recipient in the future if the issue that caused the message to bounce is resolved.";

  it.each([
    {
      name: 'Permanent',
      bounce: {
        message:
          "The recipient's email address is on the suppression list because it has a recent history of producing hard bounces.",
        subType: 'Suppressed',
        type: 'Permanent',
      },
      reason: 'hard_bounce',
    },
    {
      name: 'Permanent with temporary-sounding wording',
      bounce: {
        message: 'Mailbox disabled, do not try again',
        subType: 'General',
        type: 'Permanent',
      },
      reason: 'hard_bounce',
    },
    {
      name: 'Transient mailbox full',
      bounce: {
        message:
          "The recipient's email provider sent a bounce message because the recipient's inbox was full.",
        subType: 'MailboxFull',
        type: 'Transient',
      },
      reason: 'soft_bounce',
    },
    {
      name: 'Transient general',
      bounce: {
        message: GENERAL_BOUNCE,
        subType: 'General',
        type: 'Transient',
      },
      reason: 'soft_bounce',
    },
    {
      name: 'Undetermined',
      bounce: {
        message:
          "The recipient's email provider sent a bounce message. The bounce message didn't contain enough information for Resend to determine the reason for the bounce.",
        subType: 'Undetermined',
        type: 'Undetermined',
      },
      reason: 'soft_bounce',
    },
    {
      name: 'an unknown type',
      bounce: {
        message: GENERAL_BOUNCE,
        subType: 'General',
        type: 'SomethingNew',
      },
      reason: 'soft_bounce',
    },
    {
      name: 'a missing type with temporary wording',
      bounce: { message: 'Mailbox full, try again later' },
      reason: 'soft_bounce',
    },
    {
      name: 'a missing type with other wording',
      bounce: { message: 'User unknown' },
      reason: 'hard_bounce',
    },
  ])('saves $name as $reason', async ({ bounce, reason }) => {
    // Resend's documented email.bounced payload.
    const event = {
      type: 'email.bounced' as const,
      created_at: '2026-11-22T23:41:12.126Z',
      data: {
        broadcast_id: '8b146471-e88e-4322-86af-016cd36fd216',
        created_at: '2026-11-22T23:41:11.894Z',
        email_id: '56761188-7520-42d8-8898-ff6fc54ce618',
        message_id: '<111-222-333@email.example.com>',
        from: 'Acme <onboarding@resend.dev>',
        to: ['delivered@resend.dev'],
        subject: 'Sending this example',
        template_id: '43f68331-0622-4e15-8202-246a0388854b',
        bounce: {
          diagnosticCode: ['smtp; 550 5.5.0 Requested action not taken'],
          ...bounce,
        },
        tags: { category: 'confirm_email' },
      },
    };

    await processBounceOrComplaint(event, 'evt_type');

    expect(mockAddSuppression).toHaveBeenCalledTimes(1);
    expect(mockAddSuppression).toHaveBeenCalledWith(
      'delivered@resend.dev',
      reason,
      'webhook',
      expect.objectContaining({
        expiresAt: reason === 'soft_bounce' ? THIRTY_DAYS_LATER : undefined,
      })
    );
  });
});

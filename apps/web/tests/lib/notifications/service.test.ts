/**
 * Notification Service Tests
 * Tests for the notification dispatch service
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// The release-email cap reserves through the db; each test sets the outcome.
const releaseEmailCap = vi.hoisted(() => ({
  reserve: vi.fn<() => Promise<unknown[]>>(),
}));
vi.mock('@/lib/db', () => {
  const chain = {
    values: () => chain,
    onConflictDoUpdate: () => chain,
    returning: () => releaseEmailCap.reserve(),
  };
  return { db: { insert: () => chain } };
});

vi.mock('@/lib/entitlements/creator-plan', () => ({
  getCreatorEntitlements: vi.fn(),
}));

// Mock dependencies
vi.mock('@/lib/notifications/preferences', () => ({
  getNotificationPreferences: vi.fn(),
  markNotificationDismissed: vi.fn(),
}));

vi.mock('@/lib/notifications/push', () => ({
  sendPushNotification: vi.fn(),
}));

vi.mock('@/lib/notifications/providers/gateway', () => ({
  GatewayEmailProvider: vi.fn().mockImplementation(function (this: any) {
    this.provider = 'gateway';
    this.sendEmail = vi.fn().mockResolvedValue({
      channel: 'email',
      status: 'sent',
      provider: 'resend',
      detail: 'msg-123',
    });
  }),
}));

vi.mock('@/lib/notifications/config', () => ({
  NOTIFICATIONS_BRAND_NAME: 'Jovie',
  EMAIL_FROM_ADDRESS: 'notifications@send.jov.ie',
  EMAIL_REPLY_TO: 'reply@example.com',
}));

vi.mock('@/lib/notifications/sender-policy', () => ({
  systemSenderName: vi.fn((displayName?: string) =>
    displayName ? `${displayName} via Jovie` : undefined
  ),
}));

vi.mock('@/lib/notifications/suppression', () => ({
  isEmailSuppressed: vi.fn(),
  logDelivery: vi.fn(),
}));

vi.mock('@/lib/notifications/sms-suppression', () => ({
  isPhoneSmsSuppressed: vi.fn(),
  suppressPhoneForStop: vi.fn(),
}));

vi.mock('@/lib/notifications/providers/sms/outbound-sms', () => ({
  sendOutboundSms: vi.fn(),
}));

vi.mock('@/lib/notifications/quota', () => ({
  checkQuota: vi.fn(),
  incrementQuota: vi.fn(),
  reserveTrialFanEmail: vi.fn(),
}));

vi.mock('@/lib/notifications/reputation', () => ({
  checkReputation: vi.fn(),
  recordSend: vi.fn(),
}));

import { getCreatorEntitlements } from '@/lib/entitlements/creator-plan';
import { getEntitlements } from '@/lib/entitlements/registry';
import {
  getNotificationPreferences,
  markNotificationDismissed,
} from '@/lib/notifications/preferences';
import { sendOutboundSms } from '@/lib/notifications/providers/sms/outbound-sms';
import { sendPushNotification } from '@/lib/notifications/push';
import { checkQuota, reserveTrialFanEmail } from '@/lib/notifications/quota';
import { checkReputation } from '@/lib/notifications/reputation';
import { systemSenderName } from '@/lib/notifications/sender-policy';
import {
  dismissNotification,
  sendNotification,
  setEmailProvider,
} from '@/lib/notifications/service';
import {
  isPhoneSmsSuppressed,
  suppressPhoneForStop,
} from '@/lib/notifications/sms-suppression';
import {
  isEmailSuppressed,
  logDelivery,
} from '@/lib/notifications/suppression';
import type {
  NotificationDeliveryChannel,
  NotificationMessage,
  NotificationTarget,
} from '@/types/notifications';

const TEST_ROUTE = {
  stream: 'transactional',
  purpose: 'test',
  consent: 'account-transaction',
} as const;

describe('Notification Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sendPushNotification).mockResolvedValue({
      channel: 'push',
      status: 'sent',
      provider: 'apns',
    });
    vi.mocked(reserveTrialFanEmail).mockResolvedValue(true);
    releaseEmailCap.reserve
      .mockReset()
      .mockResolvedValue([{ includedSent: 1 }]);
    vi.mocked(getCreatorEntitlements).mockResolvedValue({
      plan: 'trial',
      entitlements: getEntitlements('trial'),
    });

    // Default mock for preferences
    vi.mocked(getNotificationPreferences).mockResolvedValue({
      channels: { email: true, sms: true, push: false },
      marketingEmails: true,
      dismissedNotificationIds: [],
      email: 'user@example.com',
    });

    // Default mock for suppression check (not suppressed)
    vi.mocked(isEmailSuppressed).mockResolvedValue({
      suppressed: false,
    });

    vi.mocked(checkReputation).mockResolvedValue({
      canSend: true,
      status: 'good',
      metrics: {
        bounceRate: 0,
        complaintRate: 0,
        totalSent: 0,
      },
    });

    vi.mocked(checkQuota).mockResolvedValue({
      allowed: true,
      remaining: { daily: 100, monthly: 1000 },
      limits: { daily: 100, monthly: 1000 },
    });

    // Default mock for delivery logging
    vi.mocked(logDelivery).mockResolvedValue(undefined);

    // Default SMS suppression: not suppressed
    vi.mocked(isPhoneSmsSuppressed).mockResolvedValue({
      suppressed: false,
      reason: null,
    });

    vi.mocked(suppressPhoneForStop).mockResolvedValue({
      contactId: 'contact-123',
    });

    // Default SMS provider: success
    vi.mocked(sendOutboundSms).mockResolvedValue({
      success: true,
      providerMessageId: 'SM_test',
      status: 'queued',
    });
  });

  describe('sendNotification', () => {
    const baseMessage: NotificationMessage = {
      id: 'test-notification-1',
      subject: 'Test Subject',
      text: 'Test content',
      html: '<p>Test content</p>',
      category: 'transactional',
      emailRoute: TEST_ROUTE,
    };

    const baseTarget: NotificationTarget = {
      email: 'user@example.com',
      creatorProfileId: 'creator-123',
    };

    it('should send email notification when channel is enabled', async () => {
      const result = await sendNotification(baseMessage, baseTarget);

      expect(result.delivered).toContain('email');
      expect(result.results).toHaveLength(1);
      expect(result.results[0].status).toBe('sent');
    });

    it('should skip notification when channel is disabled', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: false, sms: true, push: false },
        marketingEmails: true,
        dismissedNotificationIds: [],
        email: 'user@example.com',
      });

      const result = await sendNotification(baseMessage, baseTarget);

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped).toHaveLength(1);
      expect(result.skipped[0].detail).toContain('disabled');
    });

    it('should skip dismissed notifications', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: true, push: false },
        marketingEmails: true,
        dismissedNotificationIds: ['test-notification-1'],
        email: 'user@example.com',
      });

      const result = await sendNotification(baseMessage, baseTarget);

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped).toHaveLength(1);
      expect(result.skipped[0].detail).toContain('dismissed');
    });

    it('should respect dismissible flag', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: true, push: false },
        marketingEmails: true,
        dismissedNotificationIds: ['test-notification-1'],
        email: 'user@example.com',
      });

      const nonDismissibleMessage: NotificationMessage = {
        ...baseMessage,
        dismissible: false,
      };

      const result = await sendNotification(nonDismissibleMessage, baseTarget);

      // Should still send even though ID is in dismissed list
      expect(result.delivered).toContain('email');
    });

    it('should use dedupKey when provided', async () => {
      const messageWithDedupKey: NotificationMessage = {
        ...baseMessage,
        dedupKey: 'custom-dedup-key',
      };

      const result = await sendNotification(messageWithDedupKey, baseTarget);

      expect(result.dedupKey).toBe('custom-dedup-key');
    });

    it('should skip email when no email address available', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: true, push: false },
        marketingEmails: true,
        dismissedNotificationIds: [],
        email: null,
      });

      const targetWithoutEmail: NotificationTarget = {
        creatorProfileId: 'creator-123',
      };

      const result = await sendNotification(baseMessage, targetWithoutEmail);

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped).toHaveLength(1);
      expect(result.skipped[0].detail).toContain('No email');
    });

    it('should skip marketing emails when preference is disabled', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: true, push: false },
        marketingEmails: false,
        dismissedNotificationIds: [],
        email: 'user@example.com',
      });

      const marketingMessage: NotificationMessage = {
        ...baseMessage,
        category: 'marketing',
        emailRoute: TEST_ROUTE,
      };

      const result = await sendNotification(marketingMessage, baseTarget);

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped).toHaveLength(1);
      expect(result.skipped[0].detail).toContain('Marketing emails');
    });

    it('should send transactional emails regardless of marketing preference', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: true, push: false },
        marketingEmails: false,
        dismissedNotificationIds: [],
        email: 'user@example.com',
      });

      const result = await sendNotification(baseMessage, baseTarget);

      expect(result.delivered).toContain('email');
    });

    it('should use default email channel when none specified', async () => {
      const messageWithoutChannels: NotificationMessage = {
        id: 'test-2',
        subject: 'Test',
        text: 'Content',
        category: 'transactional',
        emailRoute: TEST_ROUTE,
      };

      const result = await sendNotification(messageWithoutChannels, baseTarget);

      expect(result.results).toHaveLength(1);
      expect(result.results[0].channel).toBe('email');
    });

    it('should deduplicate channels', async () => {
      const messageWithDuplicateChannels: NotificationMessage = {
        ...baseMessage,
        channels: ['email', 'email', 'email'],
      };

      const result = await sendNotification(
        messageWithDuplicateChannels,
        baseTarget
      );

      // Should only process email once
      expect(result.results).toHaveLength(1);
    });

    it('skips stale in-app channel requests instead of dispatching them', async () => {
      // `in_app` is not a delivery channel until a transport exists; a stale
      // caller must degrade to a preference-disabled skip, never a
      // "not implemented" dispatch result.
      const result = await sendNotification(
        {
          ...baseMessage,
          channels: ['in_app' as unknown as NotificationDeliveryChannel],
        },
        baseTarget
      );

      expect(result.delivered).toEqual([]);
      expect(result.skipped).toEqual([
        {
          channel: 'in_app',
          status: 'skipped',
          detail: 'Channel disabled by preferences',
        },
      ]);
    });

    it('should deliver push through APNs', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: true, push: true },
        marketingEmails: true,
        dismissedNotificationIds: [],
        email: 'user@example.com',
      });

      const messageWithPush: NotificationMessage = {
        ...baseMessage,
        channels: ['push'],
      };

      const result = await sendNotification(messageWithPush, baseTarget);

      expect(result.delivered).toEqual(['push']);
      expect(sendPushNotification).toHaveBeenCalledWith(
        messageWithPush,
        baseTarget
      );
    });

    it('should respect respectUserPreferences flag', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: true, push: false },
        marketingEmails: false,
        dismissedNotificationIds: [],
        email: 'user@example.com',
      });

      const forceMarketingMessage: NotificationMessage = {
        ...baseMessage,
        category: 'marketing',
        emailRoute: TEST_ROUTE,
        respectUserPreferences: false,
      };

      const result = await sendNotification(forceMarketingMessage, baseTarget);

      // Should send despite marketing emails being disabled
      expect(result.delivered).toContain('email');
    });

    it('should skip suppressed emails', async () => {
      vi.mocked(isEmailSuppressed).mockResolvedValue({
        suppressed: true,
        reason: 'hard_bounce',
        source: 'webhook',
      });

      const result = await sendNotification(baseMessage, baseTarget);

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped).toHaveLength(1);
      expect(result.skipped[0].detail).toContain('suppressed');
      expect(result.skipped[0].detail).toContain('hard_bounce');
    });

    it('should log suppressed deliveries', async () => {
      vi.mocked(isEmailSuppressed).mockResolvedValue({
        suppressed: true,
        reason: 'spam_complaint',
        source: 'webhook',
      });

      await sendNotification(baseMessage, baseTarget);

      expect(logDelivery).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'email',
          status: 'suppressed',
          recipientEmail: 'user@example.com',
          metadata: expect.objectContaining({
            suppressionReason: 'spam_complaint',
          }),
        })
      );
    });

    it('should log successful deliveries', async () => {
      await sendNotification(baseMessage, baseTarget);

      expect(logDelivery).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'email',
          status: 'sent',
          recipientEmail: 'user@example.com',
          providerMessageId: 'msg-123',
        })
      );
    });

    it('should check suppression with target email', async () => {
      await sendNotification(baseMessage, baseTarget);

      expect(isEmailSuppressed).toHaveBeenCalledWith('user@example.com');
    });
  });

  describe('sendNotification — SMS channel', () => {
    const smsMessage: NotificationMessage = {
      id: 'sms-1',
      subject: 'unused for sms',
      text: 'New from Tim: "Never Say a Word" — https://jov.ie/tim/never-say-a-word',
      channels: ['sms'],
      category: 'marketing',
      emailRoute: TEST_ROUTE,
    };
    const smsTarget: NotificationTarget = {
      phone: '+15551112222',
    };

    it('delivers SMS through the provider when no suppression', async () => {
      const result = await sendNotification(smsMessage, smsTarget);

      expect(result.delivered).toContain('sms');
      expect(sendOutboundSms).toHaveBeenCalledWith({
        to: '+15551112222',
        body: smsMessage.text,
      });
      expect(logDelivery).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'sms',
          status: 'sent',
          recipientPhone: '+15551112222',
          providerMessageId: 'SM_test',
        })
      );
    });

    it('skips SMS when no phone is on the target', async () => {
      const result = await sendNotification(smsMessage, { phone: null });

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped).toHaveLength(1);
      expect(result.skipped[0].detail).toContain('No phone');
      expect(sendOutboundSms).not.toHaveBeenCalled();
    });

    it('skips and logs SMS when phone is globally suppressed', async () => {
      vi.mocked(isPhoneSmsSuppressed).mockResolvedValue({
        suppressed: true,
        reason: 'stopped',
      });

      const result = await sendNotification(smsMessage, smsTarget);

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped[0].detail).toContain('SMS suppressed');
      expect(result.skipped[0].detail).toContain('stopped');
      expect(sendOutboundSms).not.toHaveBeenCalled();
      expect(logDelivery).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'sms',
          status: 'suppressed',
          recipientPhone: '+15551112222',
        })
      );
    });

    it('reports an error result when the provider fails', async () => {
      vi.mocked(sendOutboundSms).mockResolvedValue({
        success: false,
        error: 'Recipient unsubscribed',
        errorCode: '21610',
        httpStatus: 400,
        retryable: false,
      });

      const result = await sendNotification(smsMessage, smsTarget);

      expect(result.delivered).toHaveLength(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].error).toContain('Recipient unsubscribed');
      expect(logDelivery).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'sms',
          status: 'failed',
          recipientPhone: '+15551112222',
          errorMessage: 'Recipient unsubscribed',
        })
      );
    });

    it('records suppression when Twilio returns 21610 (recipient unsubscribed)', async () => {
      vi.mocked(sendOutboundSms).mockResolvedValue({
        success: false,
        error: 'Attempt to send to unsubscribed recipient',
        errorCode: '21610',
        httpStatus: 400,
        retryable: false,
      });

      const result = await sendNotification(smsMessage, smsTarget);

      expect(result.errors).toHaveLength(1);
      expect(suppressPhoneForStop).toHaveBeenCalledWith('+15551112222', {
        source: 'twilio_21610',
        providerEventId: 'sms-1',
      });
    });

    it('does NOT call suppressPhoneForStop for non-21610 failures', async () => {
      vi.mocked(sendOutboundSms).mockResolvedValue({
        success: false,
        error: 'queue full',
        errorCode: '30007',
        httpStatus: 500,
        retryable: true,
      });

      await sendNotification(smsMessage, smsTarget);

      expect(suppressPhoneForStop).not.toHaveBeenCalled();
    });

    it('does NOT throw if suppression bookkeeping fails', async () => {
      vi.mocked(sendOutboundSms).mockResolvedValue({
        success: false,
        error: 'unsubscribed',
        errorCode: '21610',
        httpStatus: 400,
        retryable: false,
      });
      vi.mocked(suppressPhoneForStop).mockRejectedValue(new Error('db down'));

      // The send already happened (and failed); suppression is best-effort.
      // A DB hiccup here must not corrupt the result chain.
      await expect(
        sendNotification(smsMessage, smsTarget)
      ).resolves.toBeDefined();
    });

    it('honors the channels=disabled preference for SMS', async () => {
      vi.mocked(getNotificationPreferences).mockResolvedValue({
        channels: { email: true, sms: false, push: false },
        marketingEmails: true,
        dismissedNotificationIds: [],
        email: null,
      });

      const result = await sendNotification(smsMessage, smsTarget);

      expect(result.delivered).toHaveLength(0);
      expect(result.skipped[0].detail).toContain('disabled');
      expect(sendOutboundSms).not.toHaveBeenCalled();
    });
  });

  describe('dismissNotification', () => {
    it('should call markNotificationDismissed with correct params', async () => {
      const target: NotificationTarget = {
        creatorProfileId: 'creator-123',
      };

      await dismissNotification('notification-id', target);

      expect(markNotificationDismissed).toHaveBeenCalledWith(
        'notification-id',
        target
      );
    });
  });

  describe('setEmailProvider', () => {
    it('should allow setting a custom email provider', async () => {
      const customProvider = {
        provider: 'debug' as const,
        sendEmail: vi.fn().mockResolvedValue({
          channel: 'email',
          status: 'sent',
          provider: 'debug',
          detail: 'debug-id',
        }),
      };

      setEmailProvider(customProvider);

      const message: NotificationMessage = {
        id: 'test',
        subject: 'Test',
        text: 'Content',
        category: 'transactional',
        emailRoute: TEST_ROUTE,
      };

      const target: NotificationTarget = {
        email: 'user@example.com',
      };

      await sendNotification(message, target);

      expect(customProvider.sendEmail).toHaveBeenCalled();
    });

    it('does not promote dedup keys to provider idempotency keys', async () => {
      const customProvider = {
        provider: 'debug' as const,
        sendEmail: vi.fn().mockResolvedValue({
          channel: 'email',
          status: 'sent',
          provider: 'debug',
          detail: 'debug-id',
        }),
      };

      setEmailProvider(customProvider);

      await sendNotification(
        {
          id: 'notification-id',
          dedupKey: 'stable-dedup-key',
          subject: 'Your code',
          text: 'Use code 123456',
          category: 'transactional',
          emailRoute: TEST_ROUTE,
        },
        { email: 'user@example.com' }
      );

      expect(customProvider.sendEmail).toHaveBeenCalledWith(
        expect.not.objectContaining({
          idempotencyKey: expect.any(String),
        })
      );
    });

    it('passes explicit provider idempotency keys', async () => {
      const customProvider = {
        provider: 'debug' as const,
        sendEmail: vi.fn().mockResolvedValue({
          channel: 'email',
          status: 'sent',
          provider: 'debug',
          detail: 'debug-id',
        }),
      };

      setEmailProvider(customProvider);

      await sendNotification(
        {
          id: 'notification-id',
          dedupKey: 'stable-dedup-key',
          idempotencyKey: 'provider-idempotency-key',
          subject: 'Invite',
          text: 'Use this invite',
          category: 'transactional',
          emailRoute: TEST_ROUTE,
        },
        { email: 'user@example.com' }
      );

      expect(customProvider.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          idempotencyKey: 'provider-idempotency-key',
        })
      );
    });

    it('uses system sender with dynamic "via Jovie" formatting', async () => {
      const customProvider = {
        provider: 'debug' as const,
        sendEmail: vi.fn().mockResolvedValue({
          channel: 'email',
          status: 'sent',
          provider: 'debug',
          detail: 'debug-id',
        }),
      };

      setEmailProvider(customProvider);

      const message: NotificationMessage = {
        id: 'release-email-1',
        subject: 'New release',
        text: 'Listen now',
        category: 'marketing',
        emailRoute: TEST_ROUTE,
        senderContext: {
          creatorProfileId: 'creator-1',
          displayName: 'Artist Name',
          emailType: 'release_notification',
        },
      };

      await sendNotification(message, { email: 'fan@example.com' });

      expect(systemSenderName).toHaveBeenCalledWith('Artist Name');
      expect(customProvider.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          ...TEST_ROUTE,
          fromName: 'Artist Name via Jovie',
        })
      );
      expect(customProvider.sendEmail).toHaveBeenCalledWith(
        expect.not.objectContaining({ from: expect.anything() })
      );
    });

    it('refuses an email without a gateway route before any side effect', async () => {
      const customProvider = {
        provider: 'debug' as const,
        sendEmail: vi.fn(),
      };
      setEmailProvider(customProvider);

      const result = await sendNotification(
        {
          id: 'no-route',
          subject: 'Hi',
          text: 'Hi',
          category: 'transactional',
        },
        { email: 'user@example.com' }
      );

      expect(customProvider.sendEmail).not.toHaveBeenCalled();
      expect(result.errors[0]?.error).toMatch(/emailRoute missing/);
    });
  });
  describe('fan sends preserve trial allowance and legacy contracts', () => {
    const fanMessage: NotificationMessage = {
      subject: 'Release',
      text: 'Listen now',
      category: 'marketing',
      emailRoute: TEST_ROUTE,
      senderContext: {
        creatorProfileId: 'artist-1',
        displayName: 'Artist',
        emailType: 'release_notification',
      },
    };
    const target = { email: 'fan@example.com', phone: '+15555550123' };
    const sendEmail = vi.fn();
    beforeEach(() => {
      sendEmail.mockReset().mockResolvedValue({
        channel: 'email',
        status: 'sent',
        detail: 'msg-1',
      });
      setEmailProvider({ provider: 'gateway', sendEmail });
    });

    // The current offer resolves canSendNotifications false (no legacy price).
    const currentOffer = (plan: 'free' | 'pro' | 'max') => ({
      plan,
      entitlements: {
        ...getEntitlements(plan),
        booleans: {
          ...getEntitlements(plan).booleans,
          canSendNotifications: false,
        },
      },
    });

    it('blocks free fan release email before provider invocation', async () => {
      vi.mocked(getCreatorEntitlements).mockResolvedValue(currentOffer('free'));
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(sendEmail).not.toHaveBeenCalled();
      expect(releaseEmailCap.reserve).not.toHaveBeenCalled();
    });

    it.each(['pro', 'max'] as const)(
      'blocks %s marketing fan email without a legacy price',
      async plan => {
        vi.mocked(getCreatorEntitlements).mockResolvedValue(currentOffer(plan));
        const result = await sendNotification(
          {
            ...fanMessage,
            channels: ['email'],
            senderContext: {
              ...fanMessage.senderContext!,
              emailType: 'marketing',
            },
          },
          target
        );
        expect(result.errors).toHaveLength(1);
        expect(sendEmail).not.toHaveBeenCalled();
      }
    );

    it.each(['pro', 'max'] as const)(
      'sends a %s release email after reserving the monthly cap',
      async plan => {
        vi.mocked(getCreatorEntitlements).mockResolvedValue(currentOffer(plan));
        const result = await sendNotification(
          { ...fanMessage, channels: ['email'] },
          target
        );
        expect(result.delivered).toEqual(['email']);
        expect(
          releaseEmailCap.reserve.mock.invocationCallOrder[0]
        ).toBeLessThan(sendEmail.mock.invocationCallOrder[0]);
      }
    );

    it('skips a Pro release email at the monthly cap without invoking the provider', async () => {
      vi.mocked(getCreatorEntitlements).mockResolvedValue(currentOffer('pro'));
      releaseEmailCap.reserve
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ overageCount: 1 }]);
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.delivered).toEqual([]);
      expect(result.skipped).toEqual([
        expect.objectContaining({
          detail: 'release_email_monthly_cap_reached',
        }),
      ]);
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it('blocks a Pro release email when the cap cannot be reserved', async () => {
      vi.mocked(getCreatorEntitlements).mockResolvedValue(currentOffer('pro'));
      releaseEmailCap.reserve.mockRejectedValueOnce(new Error('db offline'));
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it('does not open Pro SMS fan sends without a legacy price', async () => {
      vi.mocked(getCreatorEntitlements).mockResolvedValue(currentOffer('pro'));
      const result = await sendNotification(
        { ...fanMessage, channels: ['sms'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(sendOutboundSms).not.toHaveBeenCalled();
    });

    it.each(['email', 'sms'] as const)(
      'preserves existing legacy paid %s sending',
      async channel => {
        vi.mocked(getCreatorEntitlements).mockResolvedValue({
          plan: 'pro',
          entitlements: getEntitlements('pro'),
        });
        const result = await sendNotification(
          { ...fanMessage, channels: [channel] },
          target
        );
        expect(result.delivered).toEqual([channel]);
        expect(reserveTrialFanEmail).not.toHaveBeenCalled();
      }
    );

    it('blocks an exhausted trial before delivery', async () => {
      vi.mocked(reserveTrialFanEmail).mockResolvedValueOnce(false);
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it('blocks when reservation persistence fails', async () => {
      vi.mocked(reserveTrialFanEmail).mockRejectedValueOnce(
        new Error('database offline')
      );
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it('preserves existing trial email sending', async () => {
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.delivered).toEqual(['email']);
      expect(sendEmail).toHaveBeenCalledOnce();
    });

    it('denies fan email when entitlement lookup fails', async () => {
      vi.mocked(getCreatorEntitlements).mockRejectedValueOnce(
        new Error('offline')
      );
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it('reserves before provider invocation and retains the reservation on provider failure', async () => {
      sendEmail.mockResolvedValueOnce({
        channel: 'email',
        status: 'error',
        error: 'unknown delivery outcome',
      });
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(reserveTrialFanEmail).toHaveBeenCalledOnce();
      expect(
        vi.mocked(reserveTrialFanEmail).mock.invocationCallOrder[0]
      ).toBeLessThan(sendEmail.mock.invocationCallOrder[0]);
    });

    it('does not turn trial email allowance into SMS credit', async () => {
      const result = await sendNotification(
        { ...fanMessage, channels: ['sms'] },
        target
      );
      expect(result.errors).toHaveLength(1);
      expect(sendOutboundSms).not.toHaveBeenCalled();
    });

    it('preserves consent before checking allowance', async () => {
      vi.mocked(isEmailSuppressed).mockResolvedValueOnce({
        suppressed: true,
        reason: 'user_request',
      });
      const result = await sendNotification(
        { ...fanMessage, channels: ['email'] },
        target
      );
      expect(result.skipped).toHaveLength(1);
      expect(getCreatorEntitlements).not.toHaveBeenCalled();
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it.each(['claim_invite', 'transactional', 'product_update'] as const)(
      'does not gate %s on artist billing',
      async emailType => {
        const result = await sendNotification(
          {
            ...fanMessage,
            channels: ['email'],
            senderContext: { ...fanMessage.senderContext!, emailType },
          },
          target
        );
        expect(result.delivered).toEqual(['email']);
        expect(getCreatorEntitlements).not.toHaveBeenCalled();
      }
    );
  });
});

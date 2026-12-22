/**
 * Notification Service fan-send gate: the trial allowance, legacy fan-send
 * prices and the Pro monthly release email cap, all decided before any
 * provider is invoked. Split from service.test.ts to keep both files within
 * the company size budget.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/entitlements/creator-plan', () => ({
  getCreatorEntitlements: vi.fn(),
}));

vi.mock('@/lib/notifications/preferences', () => ({
  getNotificationPreferences: vi.fn(),
  markNotificationDismissed: vi.fn(),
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
  reserveEmailQuota: vi.fn(),
  releaseEmailQuota: vi.fn(),
  reserveTrialFanEmail: vi.fn(),
  reserveIncludedReleaseEmail: vi.fn(),
}));

vi.mock('@/lib/notifications/reputation', () => ({
  checkReputation: vi.fn(),
  recordSend: vi.fn(),
}));

import { getCreatorEntitlements } from '@/lib/entitlements/creator-plan';
import { getEntitlements } from '@/lib/entitlements/registry';
import { getNotificationPreferences } from '@/lib/notifications/preferences';
import { sendOutboundSms } from '@/lib/notifications/providers/sms/outbound-sms';
import {
  reserveEmailQuota,
  reserveIncludedReleaseEmail,
  reserveTrialFanEmail,
} from '@/lib/notifications/quota';
import { checkReputation } from '@/lib/notifications/reputation';
import {
  sendNotification,
  setEmailProvider,
} from '@/lib/notifications/service';
import { isPhoneSmsSuppressed } from '@/lib/notifications/sms-suppression';
import {
  isEmailSuppressed,
  logDelivery,
} from '@/lib/notifications/suppression';
import type { NotificationMessage } from '@/types/notifications';

const TEST_ROUTE = {
  stream: 'transactional',
  purpose: 'test',
  consent: 'account-transaction',
} as const;

describe('Notification Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(reserveTrialFanEmail).mockResolvedValue(true);
    vi.mocked(reserveIncludedReleaseEmail).mockResolvedValue({
      reserved: true,
      includedSent: 1,
    });
    vi.mocked(getCreatorEntitlements).mockResolvedValue({
      plan: 'trial',
      entitlements: getEntitlements('trial'),
    });
    vi.mocked(getNotificationPreferences).mockResolvedValue({
      channels: { email: true, sms: true, push: false },
      marketingEmails: true,
      dismissedNotificationIds: [],
      email: 'user@example.com',
    });
    vi.mocked(isEmailSuppressed).mockResolvedValue({ suppressed: false });
    vi.mocked(checkReputation).mockResolvedValue({
      canSend: true,
      status: 'good',
      metrics: { bounceRate: 0, complaintRate: 0, totalSent: 0 },
    });
    vi.mocked(reserveEmailQuota).mockResolvedValue({
      allowed: true,
      remaining: { daily: 100, monthly: 1000 },
      limits: { daily: 100, monthly: 1000 },
    });
    vi.mocked(logDelivery).mockResolvedValue(undefined);
    vi.mocked(isPhoneSmsSuppressed).mockResolvedValue({
      suppressed: false,
      reason: null,
    });
    vi.mocked(sendOutboundSms).mockResolvedValue({
      success: true,
      providerMessageId: 'SM_test',
      status: 'queued',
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
      expect(reserveIncludedReleaseEmail).not.toHaveBeenCalled();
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
          vi.mocked(reserveIncludedReleaseEmail).mock.invocationCallOrder[0]
        ).toBeLessThan(sendEmail.mock.invocationCallOrder[0]);
      }
    );

    it('skips a Pro release email at the monthly cap without invoking the provider', async () => {
      vi.mocked(getCreatorEntitlements).mockResolvedValue(currentOffer('pro'));
      vi.mocked(reserveIncludedReleaseEmail).mockResolvedValueOnce({
        reserved: false,
        overageCount: 1,
      });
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
      vi.mocked(reserveIncludedReleaseEmail).mockRejectedValueOnce(
        new Error('db offline')
      );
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

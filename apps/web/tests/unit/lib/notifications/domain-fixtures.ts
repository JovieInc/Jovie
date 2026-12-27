import { vi } from 'vitest';

vi.mock('@/lib/notifications/fan-sms.server', async () => {
  const { canStartFanSms } = await import(
    '@/lib/notifications/capture-validation'
  );
  return {
    isFanSmsAvailable: vi.fn((pro: boolean, country?: string) =>
      canStartFanSms(pro, true, country)
    ),
  };
});

// Mock external dependencies
vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    onConflictDoNothing: vi.fn().mockReturnThis(),
    onConflictDoUpdate: vi.fn().mockReturnThis(),
    returning: vi
      .fn()
      .mockResolvedValue([{ id: 'sub-1', confirmationKey: 'a'.repeat(64) }]),
    execute: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
  },
}));

vi.mock('@/lib/db/schema', () => ({
  audienceMembers: {},
  creatorProfiles: {},
  notificationSubscriptions: {
    id: 'id',
    creatorProfileId: 'creator_profile_id',
    email: 'email',
    phone: 'phone',
    channel: 'channel',
    preferences: 'preferences',
    artistEmailOptInAt: 'artist_email_opt_in_at',
    artistEmailOptOutAt: 'artist_email_opt_out_at',
  },
  users: {},
}));

vi.mock('@/lib/flags/server', () => ({
  checkGateForUser: vi.fn().mockResolvedValue(false),
}));

vi.mock('@/lib/notifications/analytics', () => ({
  extractPayloadProps: vi.fn().mockReturnValue({}),
  inferChannel: vi.fn().mockReturnValue('email'),
  trackServerError: vi.fn(),
  trackSubscribeAttempt: vi.fn(),
  trackSubscribeError: vi.fn(),
  trackSubscribeSuccess: vi.fn(),
  trackUnsubscribeAttempt: vi.fn(),
  trackUnsubscribeError: vi.fn(),
  trackUnsubscribeSuccess: vi.fn(),
}));

vi.mock('@/lib/notifications/audience-alert-state', () => ({
  syncAudienceAlertState: vi.fn(),
}));

vi.mock('@/lib/notifications/preferences', () => ({
  updateNotificationPreferences: vi.fn(),
}));

vi.mock('@/lib/notifications/service', () => ({
  sendNotification: vi.fn().mockResolvedValue({ delivered: [] }),
}));

vi.mock('@/lib/notifications/sms-suppression', () => ({
  isPhoneSmsSuppressed: vi
    .fn()
    .mockResolvedValue({ suppressed: false, reason: null }),
}));

vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/notifications/suppression', () => ({
  isEmailSuppressed: vi.fn().mockResolvedValue({ suppressed: false }),
}));

vi.mock('@/lib/notifications/validation', () => ({
  normalizeSubscriptionEmail: vi.fn(email =>
    email?.includes('@') ? email.toLowerCase() : null
  ),
  normalizeSubscriptionPhone: vi.fn(phone =>
    phone?.startsWith('+') ? phone : null
  ),
}));

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: vi.fn(fn => fn({ insert: vi.fn() })),
}));

vi.mock('@/app/api/audience/lib/audience-utils', () => ({
  createFingerprint: vi.fn().mockReturnValue('fingerprint-123'),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
}));

vi.mock('@/lib/tracking/fire-subscribe-event', () => ({
  fireSubscribeCAPIEvent: vi.fn().mockResolvedValue(undefined),
}));

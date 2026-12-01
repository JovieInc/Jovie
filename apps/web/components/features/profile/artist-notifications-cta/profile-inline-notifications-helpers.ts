import type { NotificationContentType } from '@/types/notifications';
import {
  profilePrimaryPillClassName,
  subscriptionPrimaryActionClassName,
  subscriptionPrimaryLinkClassName,
} from './shared';

export const DEFAULT_ALERT_PREFS: Record<NotificationContentType, boolean> = {
  newMusic: true,
  tourDates: true,
  merch: true,
  general: true,
};

const MAX_BIRTHDAY_AGE_YEARS = 120;
export const CAPTURE_SUCCESS_HOLD_MS = 1200;

export function birthdayDigitsToStorage(digits: string): string {
  const mm = digits.slice(0, 2);
  const dd = digits.slice(2, 4);
  const yyyy = digits.slice(4, 8);
  return `${yyyy}-${mm}-${dd}`;
}

export function maskCapturedContact(value: string, channel: 'email' | 'sms') {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (channel === 'sms') {
    const digits = trimmed.replaceAll(/[^\d]/g, '');
    return digits.length >= 4 ? `••• ${digits.slice(-4)}` : 'Your phone';
  }

  const [local = '', domain = ''] = trimmed.split('@');
  if (!domain) return 'Your email';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${local.length > 2 ? '•••' : '•'}@${domain}`;
}

export function isValidBirthdayDigits(digits: string): boolean {
  if (digits.length !== 8) {
    return false;
  }

  const month = Number.parseInt(digits.slice(0, 2), 10);
  const day = Number.parseInt(digits.slice(2, 4), 10);
  const year = Number.parseInt(digits.slice(4, 8), 10);

  if (
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(year)
  ) {
    return false;
  }

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (year < 1) return false;

  const utcMillis = Date.UTC(year, month - 1, day);
  if (Number.isNaN(utcMillis)) return false;

  const constructed = new Date(utcMillis);
  if (
    constructed.getUTCFullYear() !== year ||
    constructed.getUTCMonth() !== month - 1 ||
    constructed.getUTCDate() !== day
  ) {
    return false;
  }

  const now = Date.now();
  if (utcMillis > now) return false;

  const oldestAllowed = Date.UTC(
    new Date(now).getUTCFullYear() - MAX_BIRTHDAY_AGE_YEARS,
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate()
  );
  if (utcMillis < oldestAllowed) return false;

  return true;
}

export function getInlineNotificationsTriggerClassName(
  variant: 'default' | 'hero' | 'button' | 'link' | undefined
) {
  if (variant === 'hero') {
    return `${profilePrimaryPillClassName} gap-2 px-5`;
  }

  if (variant === 'link') {
    return subscriptionPrimaryLinkClassName;
  }

  return `${subscriptionPrimaryActionClassName} w-full justify-center gap-2 px-6`;
}

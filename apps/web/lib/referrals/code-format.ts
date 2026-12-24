import {
  MAX_REFERRAL_CODE_LENGTH,
  MIN_REFERRAL_CODE_LENGTH,
  REFERRAL_CODE_PATTERN,
} from './config';

/** Referral code generation and format validation. */

export function generateRandomCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'; // No ambiguous chars
  const limit = Math.floor(2 ** 32 / chars.length) * chars.length;
  const randomBytes = crypto.getRandomValues(new Uint32Array(8));
  let code = '';
  for (let i = 0; i < 8; i++) {
    let val = randomBytes[i];
    while (val >= limit) {
      val = crypto.getRandomValues(new Uint32Array(1))[0];
    }
    code += chars[val % chars.length];
  }
  return code;
}

export function validateReferralCode(code: string): string | null {
  const trimmed = code.trim();
  if (trimmed.length < MIN_REFERRAL_CODE_LENGTH) {
    return `Code must be at least ${MIN_REFERRAL_CODE_LENGTH} characters`;
  }
  if (trimmed.length > MAX_REFERRAL_CODE_LENGTH) {
    return `Code must be at most ${MAX_REFERRAL_CODE_LENGTH} characters`;
  }
  if (!REFERRAL_CODE_PATTERN.test(trimmed)) {
    return 'Code must contain only letters, numbers, and hyphens';
  }
  return null;
}

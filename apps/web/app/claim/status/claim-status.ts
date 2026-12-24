import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';

export const CLAIM_STATUS_ERRORS = {
  no_place: 'Choose where you put the code, then send it again.',
  old_code: 'That code no longer works. Use the one on this page.',
  not_saved: 'We couldn’t save that. Try again in a minute.',
} as const;

export type ClaimStatusError = keyof typeof CLAIM_STATUS_ERRORS;

export function parseClaimStatusError(value: unknown): ClaimStatusError | null {
  return typeof value === 'string' && Object.hasOwn(CLAIM_STATUS_ERRORS, value)
    ? (value as ClaimStatusError)
    : null;
}

export function claimStatusSignInHref(): string {
  return `${APP_ROUTES.SIGNIN}?${new URLSearchParams({ redirect_url: CLAIM_STATUS_HREF })}`;
}

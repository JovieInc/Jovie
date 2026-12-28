export interface ChangelogEmailSignupCopy {
  readonly idleHeading: string;
  readonly buttonLabel: string;
  readonly consent: string;
  readonly successHeading: string;
  readonly successDescription: string;
  readonly subscribedHeading: string;
  readonly subscribedDescription: string;
}

export const DEFAULT_COPY: ChangelogEmailSignupCopy = {
  idleHeading: 'Get updates',
  buttonLabel: 'Subscribe',
  consent: 'Unsubscribe anytime.',
  successHeading: 'Check your email',
  successDescription:
    'Confirm your subscription to receive Jovie changelog emails.',
  subscribedHeading: 'Jovie changelog',
  subscribedDescription: 'This email already receives the Jovie changelog.',
};

export const TURNSTILE_FAILURE_STATUSES = new Set([
  'error',
  'expired',
  'timeout',
  'unsupported',
  'unconfigured',
]);

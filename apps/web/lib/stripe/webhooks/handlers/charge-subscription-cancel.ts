const ALREADY_CANCELED_ERROR_CODES = new Set([
  'resource_missing',
  'subscription_already_canceled',
]);

export function isStripeSubscriptionAlreadyCanceledError(
  error: unknown
): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const code =
    'code' in error && typeof error.code === 'string' ? error.code : '';
  const message =
    'message' in error && typeof error.message === 'string'
      ? error.message
      : '';

  return (
    ALREADY_CANCELED_ERROR_CODES.has(code) ||
    /already (?:been )?cancel+ed|no such subscription/i.test(message)
  );
}

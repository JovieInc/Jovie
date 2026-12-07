const MAX_PROVIDER_EVENT_AGE_MS = 6 * 60 * 60 * 1000;

export function providerTimestamp(payload: {
  webhookTimestamp?: string | number;
}): string | null {
  if (payload.webhookTimestamp === undefined) return null;
  const numeric = Number(payload.webhookTimestamp);
  const parsed = Number.isFinite(numeric)
    ? numeric < 10_000_000_000
      ? numeric * 1000
      : numeric
    : Date.parse(String(payload.webhookTimestamp));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function staleProviderEvent(
  timestamp: string | null,
  now = Date.now()
): boolean {
  if (!timestamp) return false;
  const observed = Date.parse(timestamp);
  return observed > now + 60_000 || now - observed > MAX_PROVIDER_EVENT_AGE_MS;
}

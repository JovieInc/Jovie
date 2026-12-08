export const FEED_TIMEOUT_MS = 60_000;
export const FEED_MAX_BYTES = 8 * 1024 * 1024;

export async function fetchStageFeed(
  fetchImpl,
  url,
  headers = {},
  timeoutMs = FEED_TIMEOUT_MS
) {
  const response = await fetchImpl(url, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > FEED_MAX_BYTES) throw new Error('feed exceeds size cap');
  const getHeader = name => response.headers?.get?.(name) ?? null;
  const completeHeader = getHeader('x-stage-feed-complete');
  const readErrorsRaw = Number(getHeader('x-stage-feed-read-errors') ?? 0);
  const readErrors =
    Number.isSafeInteger(readErrorsRaw) && readErrorsRaw > 0
      ? readErrorsRaw
      : 0;
  return {
    text,
    complete: completeHeader !== 'false' && readErrors === 0,
    readErrors,
  };
}

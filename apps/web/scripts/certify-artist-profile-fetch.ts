/** Retry one thrown request. HTTP and semantic failures remain decisive. */
export async function probeWithRetry(
  fetcher: typeof fetch,
  url: string,
  {
    timeoutMs = 15_000,
    ...request
  }: { timeoutMs?: number; cache?: RequestCache } = {}
) {
  const probe = () =>
    fetcher(url, {
      ...request,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    });
  try {
    return await probe();
  } catch {
    await new Promise(resolve => setTimeout(resolve, 1_000));
    return probe();
  }
}

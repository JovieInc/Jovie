import type { ProviderHealthEntry } from './runner';

type PublicFailure = Exclude<ProviderHealthEntry['status'], 'ok' | 'timeout'>;

export async function readPublicBody(
  fetcher: typeof fetch,
  url: string,
  signal: AbortSignal,
  format: 'json' | 'html'
): Promise<{ body: string } | { status: PublicFailure }> {
  const response = await fetcher(url, {
    signal,
    redirect: 'error',
    credentials: 'omit',
    headers: { Accept: format === 'json' ? 'application/json' : 'text/html' },
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    if (response.status === 404 || response.status === 410) {
      return { status: 'not_found' };
    }
    if (response.status === 429) return { status: 'rate_limited' };
    return { status: 'upstream_error' };
  }
  if (!response.body) return { status: 'upstream_error' };

  const limit = format === 'json' ? 32 * 1024 : 512 * 1024;
  const reader = response.body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  signal.addEventListener('abort', cancel, { once: true });
  try {
    if (signal.aborted) cancel();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return { body: body + decoder.decode() };
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        cancel();
        return { status: 'upstream_error' };
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

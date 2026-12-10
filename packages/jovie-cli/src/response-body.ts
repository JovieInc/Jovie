const MAX_RESPONSE_BODY_BYTES = 1_048_576;

/** Response consumption shares the request deadline and has a hard byte cap. */
export async function readResponseBody(
  response: Response,
  signal: AbortSignal,
  maxBytes = MAX_RESPONSE_BODY_BYTES
): Promise<string> {
  if (!response.body) {
    if (signal.aborted)
      throw new Error('Response deadline exceeded or canceled.');
    return '';
  }
  const reader = response.body.getReader();
  if (signal.aborted) {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
    throw new Error('Response deadline exceeded or canceled.');
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  let rejectAbort: (reason: unknown) => void = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectAbort = reject;
  });
  const onAbort = () => {
    rejectAbort(new Error('Response deadline exceeded or canceled.'));
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', onAbort, { once: true });
  if (signal.aborted) onAbort();
  async function consume(): Promise<string> {
    for (;;) {
      const part = await reader.read();
      if (signal.aborted)
        throw new Error('Response deadline exceeded or canceled.');
      if (part.done) break;
      size += part.value.length;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new Error(
          maxBytes === MAX_RESPONSE_BODY_BYTES
            ? 'Response body exceeds 1 MiB.'
            : `Response body exceeds ${maxBytes} bytes.`
        );
      }
      if (part.value.length) chunks.push(part.value);
    }
    return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
  }
  try {
    return await Promise.race([consume(), aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
}

/**
 * Read and drop a response body the caller does not need.
 *
 * Chromium keeps a `no-store` response open until its body is read, so a
 * caller that returns early on a denied call leaves the request running for
 * the life of the page (JOV-17882). Reading ends it cleanly; cancelling would
 * report the request as failed. Never throws, so callers do not await it.
 */
export async function discardResponseBody(response: Response): Promise<void> {
  try {
    await response.text();
  } catch {
    // Aborted, already read or broken bodies have nothing left to release.
  }
}

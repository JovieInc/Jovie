export const BUILD_RESPONSE_EVENT = 'jovie:build-response';
export const BUILD_RESPONSE_HEADER = 'x-jovie-build';

const BUILD_SHA_PATTERN = /^[0-9a-f]{40}$/;

export function buildShaFromResponse(
  requestUrl: string,
  response: Pick<Response, 'headers' | 'ok'>,
  origin: string
): string | null {
  if (!response.ok) return null;

  try {
    if (new URL(requestUrl, origin).origin !== origin) return null;
  } catch {
    return null;
  }

  const sha = response.headers?.get?.(BUILD_RESPONSE_HEADER)?.trim();
  return sha && BUILD_SHA_PATTERN.test(sha) ? sha : null;
}

export function publishBuildResponseForBrowser(
  requestUrl: string,
  response: Pick<Response, 'headers' | 'ok'>
): void {
  if (typeof globalThis.window === 'undefined') return;
  const buildSha = buildShaFromResponse(
    requestUrl,
    response,
    globalThis.window.location.origin
  );
  if (buildSha) {
    globalThis.window.dispatchEvent(
      new CustomEvent(BUILD_RESPONSE_EVENT, { detail: buildSha })
    );
  }
}

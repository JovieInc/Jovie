import { APP_ROUTES } from '@/constants/routes';
export const ONBOARDING_REQUEST_MS = 15_000;
export const ONBOARDING_LOOKUP = {
  timeout: ONBOARDING_REQUEST_MS,
  retries: 1,
} as const;
export const REQUEST_EXHAUSTED = 'ONBOARDING_REQUEST_EXHAUSTED';
export const CONTEXT_CHANGED = 'jovie:onboarding-context-changed';

/** Bound the body too. A response can stop after its headers or mid-event.
 * Replay the original serialized turn, including its client message id.
 * Never retry cancellation, a challenge, a quota denial or a stale context.
 */
export async function onboardingRequest(
  input: RequestInfo | URL,
  init: RequestInit,
  draft?: string
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    init.signal?.throwIfAborted();
    const controller = new AbortController();
    const signal = init.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    const timer = setTimeout(
      () =>
        controller.abort(
          new DOMException('Onboarding request timed out', 'TimeoutError')
        ),
      ONBOARDING_REQUEST_MS
    );
    try {
      const response = await fetch(input, { ...init, signal });
      if (response.body) {
        // Consume a clone before exposing any partial assistant turn to useChat.
        await response.clone().arrayBuffer();
      }
      signal.throwIfAborted();
      if (response.status === 408 || response.status >= 500) {
        if (!attempt) continue;
        if (draft !== undefined)
          throw new Error('Onboarding service unavailable');
      }
      if (
        init.method === 'POST' &&
        (response.status === 409 || response.status === 403)
      ) {
        const body = await response
          .clone()
          .json()
          .catch(() => null);
        if (
          (response.status === 409 &&
            body?.errorCode === 'ONBOARDING_CONTEXT_CHANGED') ||
          (response.status === 403 && body?.errorCode === 'ACCOUNT_UNAVAILABLE')
        ) {
          window.dispatchEvent(
            new CustomEvent(CONTEXT_CHANGED, { detail: draft })
          );
        }
      }
      return response;
    } catch (error) {
      if (
        init.signal?.aborted ||
        (error instanceof DOMException &&
          error.name === 'AbortError' &&
          !signal.aborted)
      )
        throw error;
      if (attempt) {
        if (draft === undefined) throw error;
        throw Object.assign(new Error('Your choice could not be saved.'), {
          errorCode: REQUEST_EXHAUSTED,
          cause: error,
        });
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

export function restoreDestination(
  body: unknown,
  identity: string
): string | null {
  if (
    !body ||
    typeof body !== 'object' ||
    !('errorCode' in body) ||
    body.errorCode !== 'ONBOARDING_ACCESS_CHANGED' ||
    !('identityId' in body) ||
    body.identityId !== identity ||
    !('redirectTo' in body)
  )
    return null;
  const destination = body.redirectTo;
  return destination === APP_ROUTES.DASHBOARD ||
    destination === APP_ROUTES.UNAVAILABLE ||
    destination === APP_ROUTES.USER_CREATION_ERROR
    ? destination
    : null;
}

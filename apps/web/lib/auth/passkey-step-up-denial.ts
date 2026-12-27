/**
 * One refusal contract for "you are the operator, but this session has no live
 * passkey step-up". A bare 403 reads as a broken button (2026-12-26: Approve
 * above the Ovie composer answered "Not recorded" forever), so every operator
 * write says which 403 it is and the client can ask for the passkey.
 *
 * Client-safe: no server imports.
 */
export const PASSKEY_STEP_UP_REQUIRED = {
  error: 'Verify your passkey for this privileged action.',
  code: 'PASSKEY_STEP_UP_REQUIRED',
} as const;

/** 403 body for a caller `getOvieOperatorEntitlements` did not admit. */
export function operatorForbiddenBody(entitlements: {
  readonly passkeyStepUpRequired?: boolean;
}): { readonly error: string; readonly code?: string } {
  return entitlements.passkeyStepUpRequired
    ? PASSKEY_STEP_UP_REQUIRED
    : { error: 'Forbidden' };
}

/** True when a refused operator write only needs a passkey. */
export async function needsPasskeyStepUp(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  try {
    const body: unknown = await response.clone().json();
    return (
      typeof body === 'object' &&
      body !== null &&
      (body as { code?: unknown }).code === PASSKEY_STEP_UP_REQUIRED.code
    );
  } catch {
    return false;
  }
}

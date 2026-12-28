/**
 * What a decision route's 409 means (JOV-18373). Two very different things
 * came back under that one status: "someone already decided this" and "we
 * refused to save it". The inbox read both as already saved, so a refused
 * answer looked recorded and came back on the next refresh.
 *
 * Client-safe: no server imports.
 */
const ALREADY_DECIDED = new Set(['already_decided', 'already_reviewed']);

/** Why nothing was saved, in words that say what to do about it. */
const REFUSED: Readonly<Record<string, string>> = {
  no_subscription:
    'Not saved. The payment to refund could not be found, so the claim was not rejected.',
  identity_conflict:
    'Not saved. Another account already holds this artist, so the claim was not approved.',
  decision_in_progress:
    'Not saved. Another answer to this is being saved. Retry in a moment.',
};
const NOT_SAVED = 'Not saved. Retry.';

export type InboxDecisionOutcome =
  | { readonly kind: 'saved' }
  | { readonly kind: 'already-decided' }
  | { readonly kind: 'not-saved'; readonly message: string };

/** Only a clear "already decided" counts as one. Anything else was not saved. */
export async function inboxDecisionOutcome(
  response: Response
): Promise<InboxDecisionOutcome> {
  if (response.ok) return { kind: 'saved' };
  let codes: unknown[] = [];
  try {
    const body: unknown = await response.clone().json();
    if (body && typeof body === 'object') {
      const { code, error } = body as { code?: unknown; error?: unknown };
      codes = [code, error];
    }
  } catch {
    // No readable reason. It is still not saved.
  }
  const known = codes.filter(
    (code): code is string => typeof code === 'string'
  );
  if (response.status === 409 && known.some(code => ALREADY_DECIDED.has(code)))
    return { kind: 'already-decided' };
  const reason = known.find(code => Object.hasOwn(REFUSED, code));
  return {
    kind: 'not-saved',
    message: (reason && REFUSED[reason]) || NOT_SAVED,
  };
}

/** An answer on its way to the server, kept until the server has it. */
export interface UnsavedDecision {
  readonly decision: 'approve' | 'reject';
  readonly notes: string;
}

const KEY = 'ovie:unsaved-decisions';

function readAll(): Record<string, UnsavedDecision> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object'
      ? (value as Record<string, UnsavedDecision>)
      : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, UnsavedDecision>) {
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Without storage the answer still shows as not saved in this tab.
  }
}

export function keepUnsavedDecision(id: string, answer: UnsavedDecision) {
  writeAll({ ...readAll(), [id]: answer });
}

export function forgetUnsavedDecision(id: string) {
  const { [id]: _saved, ...rest } = readAll();
  writeAll(rest);
}

export function unsavedDecisionFor(id: string): UnsavedDecision | null {
  const answer = readAll()[id];
  return answer?.decision === 'approve' || answer?.decision === 'reject'
    ? { decision: answer.decision, notes: String(answer.notes ?? '') }
    : null;
}

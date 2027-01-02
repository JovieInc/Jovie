/**
 * What the artist typed into a draft card, and what a save replaced.
 *
 * Phones reload a page after switching apps, which would lose the edit and the
 * way back. Session storage survives that reload and goes with the tab, so no
 * profile text stays behind on a shared computer.
 */

const STORAGE_KEY_PREFIX = 'jovie:chat-proposal-draft:v1:';

export interface ProposalDraftMemory {
  /** The artist's own wording, not saved yet. */
  readonly text?: string;
  /** The saved value and the one it replaced, for Undo. */
  readonly replaced?: { readonly before: string; readonly saved: string };
}

export function readProposalDraft(
  proposalId: string | undefined
): ProposalDraftMemory {
  if (!proposalId) return {};
  try {
    const raw = globalThis.sessionStorage?.getItem(
      STORAGE_KEY_PREFIX + proposalId
    );
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== 'object' || parsed === null) return {};
    const { text, replaced } = parsed as Record<string, unknown>;
    const pair = replaced as Record<string, unknown> | null | undefined;
    return {
      ...(typeof text === 'string' ? { text } : {}),
      ...(typeof pair?.before === 'string' && typeof pair.saved === 'string'
        ? { replaced: { before: pair.before, saved: pair.saved } }
        : {}),
    };
  } catch {
    return {};
  }
}

/** Merges into what is kept; an undefined value forgets that part. */
export function rememberProposalDraft(
  proposalId: string | undefined,
  patch: ProposalDraftMemory
): void {
  if (!proposalId) return;
  try {
    globalThis.sessionStorage?.setItem(
      STORAGE_KEY_PREFIX + proposalId,
      JSON.stringify({ ...readProposalDraft(proposalId), ...patch })
    );
  } catch {
    // Quota or private mode: the card still works until the page reloads.
  }
}

import { getInitials } from '@jovie/ui';

/** Grapheme-safe initials; delegates to the canonical Avatar contract. */
export function getMonogramInitials(name: string | null | undefined): string {
  return getInitials(name ?? '');
}

/**
 * Deterministic monogram fill class derived from a name. Neutral surfaces
 * only: colour never fills an avatar block, so names vary by surface and
 * text weight.
 */
const MONOGRAM_PALETTE = [
  'bg-surface-2 text-primary-token',
  'bg-surface-2 text-secondary-token',
  'bg-surface-1 text-secondary-token',
  'bg-surface-3 text-primary-token',
] as const;

export function getMonogramTone(name: string | null | undefined): string {
  const seed = (name ?? '').trim();
  if (!seed) return MONOGRAM_PALETTE[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_PALETTE[hash % MONOGRAM_PALETTE.length];
}

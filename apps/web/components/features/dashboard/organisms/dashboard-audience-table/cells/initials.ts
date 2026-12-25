import { getInitials } from '@jovie/ui';

/** Grapheme-safe initials; delegates to the canonical Avatar contract. */
export function getMonogramInitials(name: string | null | undefined): string {
  return getInitials(name ?? '');
}

/**
 * Deterministic monogram fill class derived from a name. Returns one of a
 * curated low-saturation palette (no gold, no semantic colors that overlap
 * with state pills).
 */
const MONOGRAM_PALETTE = [
  '[--face:#3a4a5c]',
  '[--face:#54405c]',
  '[--face:#3b4f4a]',
  '[--face:#5a4650]',
  '[--face:#444a66]',
  '[--face:#4e4a42]',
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

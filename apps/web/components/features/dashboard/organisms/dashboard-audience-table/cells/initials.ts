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
  '[--face:var(--audience-face-0)]',
  '[--face:var(--audience-face-1)]',
  '[--face:var(--audience-face-2)]',
  '[--face:var(--audience-face-3)]',
  '[--face:var(--audience-face-4)]',
  '[--face:var(--audience-face-5)]',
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

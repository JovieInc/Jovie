// Pure helpers for PillSearch: fuzzy scoring, slash parsing, value options
// and pill ids.
import {
  FIELD_LABEL,
  type FilterField,
  SLASH_ALIAS,
} from './pill-search.types';

export type Suggestion =
  | { kind: 'value'; field: FilterField; value: string; score: number }
  | { kind: 'field'; field: FilterField; score: number };

export function fuzzy(needle: string, hay: string): number {
  if (!needle) return 1;
  const n = needle.toLowerCase();
  const h = hay.toLowerCase();
  if (h === n) return 100;
  if (h.startsWith(n)) return 80;
  if (h.includes(n)) return 60;
  const initials = h
    .split(/[^a-z0-9]+/)
    .map(w => w[0])
    .join('');
  if (initials.startsWith(n)) return 70;
  let i = 0;
  for (const c of h) {
    if (c === n[i]) i++;
    if (i === n.length) return 30;
  }
  return 0;
}

export type SlashParse =
  | null
  | { kind: 'choosing'; query: string }
  | { kind: 'scoped'; field: FilterField; query: string };

export function parseSlash(text: string): SlashParse {
  if (!text.startsWith('/')) return null;
  const rest = text.slice(1);
  const space = rest.indexOf(' ');
  if (space === -1) return { kind: 'choosing', query: rest };
  const cmd = rest.slice(0, space).toLowerCase();
  const query = rest.slice(space + 1);
  const aliased = SLASH_ALIAS[cmd];
  if (aliased) return { kind: 'scoped', field: aliased, query };
  const matched = (Object.keys(FIELD_LABEL) as FilterField[]).find(
    f => f === cmd || FIELD_LABEL[f].toLowerCase() === cmd
  );
  if (matched) return { kind: 'scoped', field: matched, query };
  return { kind: 'choosing', query: rest };
}

export function fieldValueOptions(
  field: FilterField,
  artistOptions: readonly string[],
  titleOptions: readonly string[],
  albumOptions: readonly string[],
  statusOptions: readonly string[],
  approvalOptions: readonly string[],
  hasOptions: readonly string[]
): readonly string[] {
  switch (field) {
    case 'artist':
      return artistOptions;
    case 'title':
      return titleOptions;
    case 'album':
      return albumOptions;
    case 'status':
      return statusOptions;
    case 'approval':
      return approvalOptions;
    case 'has':
      return hasOptions;
  }
}

export function newPillId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  // Browser without randomUUID (rare, but pre-Safari 15.4 etc.) — fall back
  // to a counter-based id that's still unique within the same module load.
  newPillIdFallbackCounter += 1;
  return `pill-${Date.now()}-${newPillIdFallbackCounter}`;
}
let newPillIdFallbackCounter = 0;

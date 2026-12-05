// Test-only copy guards for the founder marketing rules concise-marketing-copy,
// no-repeated-closing-copy and no-repeated-headlines.

// ------------------------------------------------------- concise-marketing-copy

/**
 * Character budgets. Marketing headings render at roughly 0.5em average glyph
 * width, so a 2-line H1/H2 at the narrowest content column we ship (~20ch of
 * display text per line at the 40px floor on a 360px phone) holds about 2 x 24
 * characters. We budget conservatively at the wider text-balance measure the
 * homepage actually uses: 2 lines x 36 chars for H1/H2, 3 x 40 for H3, and
 * 28 chars for a single-line eyebrow. Changing a budget is a founder call.
 */
export const COPY_BUDGET = Object.freeze({
  h1: 72,
  h2: 72,
  h3: 120,
  eyebrow: 28,
});

export type CopyKind = keyof typeof COPY_BUDGET;

export interface CopyBudgetViolation {
  readonly path: string;
  readonly kind: CopyKind;
  readonly length: number;
  readonly budget: number;
  readonly text: string;
}

function kindForKey(key: string): CopyKind | null {
  if (key === 'headline' || key === 'title' || key === 'h1') return 'h1';
  if (key === 'eyebrow' || key === 'kicker') return 'eyebrow';
  return null;
}

/**
 * Walks a copy record. `headline`/`title` keys are budgeted as H1/H2 (72 is the
 * 2-line ceiling), `eyebrow`/`kicker` keys as one-line eyebrows. Only string
 * leaves are checked; pass the record's own object, not rendered markup.
 */
export function checkCopyBudgets(
  record: unknown,
  trail = ''
): CopyBudgetViolation[] {
  if (!record || typeof record !== 'object') return [];
  const out: CopyBudgetViolation[] = [];
  for (const [key, value] of Object.entries(record)) {
    const path = trail ? `${trail}.${key}` : key;
    if (typeof value === 'string') {
      const kind = kindForKey(key);
      if (kind && value.length > COPY_BUDGET[kind]) {
        out.push({
          path,
          kind,
          length: value.length,
          budget: COPY_BUDGET[kind],
          text: value,
        });
      }
    } else if (value && typeof value === 'object') {
      out.push(...checkCopyBudgets(value, path));
    }
  }
  return out;
}

// ------------------------------------------------------ no-repeated-closing-copy

const CLOSING_KEYS = new Set([
  'claim',
  'close',
  'closing',
  'finalcta',
  'final',
]);

/** Collects `headline` strings that sit under a closing-section key. */
export function collectClosingHeadlines(
  record: unknown,
  source: string,
  inClosing = false
): { source: string; headline: string }[] {
  if (!record || typeof record !== 'object') return [];
  const out: { source: string; headline: string }[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string') {
      if (inClosing && key === 'headline')
        out.push({ source, headline: value });
    } else {
      out.push(
        ...collectClosingHeadlines(
          value,
          source,
          inClosing || CLOSING_KEYS.has(key.toLowerCase())
        )
      );
    }
  }
  return out;
}

export function duplicateClosingHeadlines(
  entries: readonly { source: string; headline: string }[]
): string[] {
  const seen = new Map<string, Set<string>>();
  for (const { source, headline } of entries) {
    const key = headline
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, ' ')
      .trim();
    seen.set(key, (seen.get(key) ?? new Set()).add(source));
  }
  return [...seen.entries()]
    .filter(([, sources]) => sources.size > 1)
    .map(([key, sources]) => `${key} <- ${[...sources].sort().join(', ')}`);
}

// ------------------------------------------------------- no-repeated-headlines

/** Collects every `headline` string in a copy record, with its dotted path. */
export function collectHeadlines(
  record: unknown,
  source: string,
  trail = ''
): { source: string; headline: string }[] {
  if (!record || typeof record !== 'object') return [];
  const out: { source: string; headline: string }[] = [];
  for (const [key, value] of Object.entries(record)) {
    const where = trail ? `${trail}.${key}` : key;
    if (typeof value === 'string') {
      if (key === 'headline')
        out.push({ source: `${source}:${where}`, headline: value });
    } else {
      out.push(...collectHeadlines(value, source, where));
    }
  }
  return out;
}

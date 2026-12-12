import type { PageRecordFamily } from './factory/pageRecord';

/**
 * Canonical marketing page assembly modes. Every public marketing route glob
 * resolves through one of these paths (see `MARKETING_ASSEMBLER_BY_GLOB`).
 *
 * - `marketing-page`: published DS section registry (`marketing-page/<key>`)
 * - `page-spec`: certified page-spec sections (`page-spec/<key>`)
 * - `factory`: validated page records (`content/pages/<family>/`)
 * - `legacy`: bespoke route modules until migrated (baseline-ratcheted)
 */
export const MARKETING_ASSEMBLER_KINDS = [
  'marketing-page',
  'page-spec',
  'factory',
  'legacy',
] as const;

export type MarketingAssemblerKind = (typeof MARKETING_ASSEMBLER_KINDS)[number];

export type MarketingAssemblerBinding =
  | {
      readonly kind: 'marketing-page';
      readonly recordKey: string;
    }
  | {
      readonly kind: 'page-spec';
      readonly recordKey: string;
    }
  | {
      readonly kind: 'factory';
      readonly family: PageRecordFamily;
    }
  | {
      readonly kind: 'legacy';
      readonly note: string;
    };

/** Globs relative to `apps/web/app/`. */
const CANONICAL_BINDINGS: Readonly<Record<string, MarketingAssemblerBinding>> =
  {
    '(home)/page.tsx': { kind: 'marketing-page', recordKey: 'home' },
    '(marketing)/solutions/[audience]/page.tsx': {
      kind: 'factory',
      family: 'solutions',
    },
    '(marketing)/compare/page.tsx': { kind: 'page-spec', recordKey: 'compare' },
  };

const LEGACY_NOTE =
  'Bespoke landing module; migrate to page-spec, factory, or marketing-page.';

export function marketingAssemblerBindingForGlob(
  glob: string
): MarketingAssemblerBinding {
  return CANONICAL_BINDINGS[glob] ?? { kind: 'legacy', note: LEGACY_NOTE };
}

export function isCanonicalMarketingAssembler(
  binding: MarketingAssemblerBinding
): boolean {
  return binding.kind !== 'legacy';
}

export const MARKETING_CANONICAL_ASSEMBLER_GLOBS = Object.keys(
  CANONICAL_BINDINGS
) as readonly string[];

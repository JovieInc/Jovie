import type { ProductCapabilityId } from '@/data/product-truth/registry';
import type { ProposedSectionId } from './designGaps';
import type { RecipeId } from './recipes';
import type { MarketingSectionId } from './sections';

export type RenderedSectionBinding =
  | {
      readonly kind: 'approved-section';
      readonly sectionId: MarketingSectionId;
      readonly componentPath: string;
      readonly variantId?: string;
      /** Stable identity for otherwise equal repeated production beats. */
      readonly occurrenceId?: string;
    }
  | {
      readonly kind: 'proposal';
      readonly proposalId: ProposedSectionId;
    };

/**
 * Product evidence kind (JOV-6917, invariant `product-page-shows-product`):
 * the canonical product UI a product route must render.
 * - `framed-screenshot`: a captured product frame (e.g. ProductScreenshotFrame
 *   or an approved screenshot-registry image in a device/frame treatment).
 * - `interactive-mockup`: the real interactive product primitive mounted on
 *   the page (claim form, smart-link dial, merch design carousel, paste form,
 *   demo visual, notification cards).
 * - `annotated-callout`: an annotated callout from the callout family.
 */
export type ProductEvidenceKind =
  | 'framed-screenshot'
  | 'interactive-mockup'
  | 'annotated-callout';

interface ProductEvidenceLocation {
  /**
   * Source file that renders the evidence (the landing component or the
   * evidence component itself). Must exist on disk.
   */
  readonly componentPath: string;
  /**
   * `data-testid` the rendered page must expose inside the hero section
   * (desktop above-the-fold) or the first two top-level sections (mobile).
   */
  readonly testId: string;
}

/**
 * Planned descriptions are explicit announcement fallbacks, not product UI
 * proof. They are allowed only for a route's public interest-capture capability.
 * Live product routes must still show their actual product evidence.
 */
export type ProductEvidenceDeclaration = ProductEvidenceLocation &
  (
    | { readonly kind: ProductEvidenceKind }
    | {
        readonly kind: 'planned-description';
        readonly capabilityId: ProductCapabilityId;
      }
  );

/** A route entry — either bound to a recipe or exempt with a sanctioned reason. */
export interface RouteManifestEntry {
  /** Route glob relative to apps/web/app/ (e.g. '(marketing)/about/page.tsx', '(home)/page.tsx'). */
  readonly glob: string;
  /** Recipe this route implements — required unless `exempt`. */
  readonly recipeId?: RecipeId;
  /** Ordered production bindings. Repeated section ids are legal recipe beats. */
  readonly renderedSections: readonly RenderedSectionBinding[];
  /**
   * Evidence that `renderedSections` matches the mounted source. `verified`
   * certifies section bindings only — NOT design-invariant compliance. A
   * verified route can still carry invariant debt; that lives in
   * tests/unit/marketing/marketing-route-source-invariants.baseline.json
   * (source) and tests/product-screenshots/route-dom-marketing-baseline.json
   * (rendered DOM), both decrease-only.
   */
  readonly bindingEvidence: {
    readonly status: 'verified' | 'unverified' | 'exempt';
    readonly source: string;
    readonly notes?: string;
  };
  /**
   * Exemption — when present, the route is NOT a recipe-composable page.
   * DX2 escape hatch: requires Linear ID + approvedBy + prUrl + optional expires.
   * The exemption ratchet (decrease-only baseline JSON) applies to legacy/
   * unapproved exemptions only; sanctioned exemptions with these fields are
   * ratchet-exempt (the count of unsanctioned exemptions must not increase).
   */
  readonly exempt?: {
    readonly reason: string;
    readonly linearId: string; // JOV-XXXX — mandatory per no-orphan rule
    readonly approvedBy: string;
    readonly prUrl: string;
    readonly expires?: string; // ISO date; optional
  };
  /** Per-route lifecycle — status of this binding, not the recipe. */
  readonly status: 'active' | 'deprecated' | 'removed';
  readonly specVersion: string; // MARKETING_SPEC_VERSION at binding time
  /** Intended visual language for art-direction review (rule 7). */
  readonly visualLanguage: 'precision' | 'cinematic' | 'mixed';
  /** Canonical URL the route serves (for cross-reference). */
  readonly url: string;
  /**
   * Concrete public path used by the pre-migration render gate. Exact routes
   * default to `url`; wildcard routes and intentional legacy redirects must
   * declare a fixture explicitly so CI never tests an unresolved glob.
   */
  readonly healthCheck?: {
    readonly path: string;
    readonly expected: 'page' | 'redirect' | 'not-found';
    readonly waitFor?: string;
    /** Explicit fallback roots: census must verify identity and hidden state. */
    readonly runtimeFallbacks?: readonly {
      readonly selector: string;
      readonly componentPath: string;
      readonly hiddenWhen: 'scripting-enabled';
    }[];
    readonly allowedFinalPaths?: readonly string[];
    /** Redirect destination is an app route outside this manifest (e.g. /start, the (dynamic)/ onboarding chat); fail-closed without it when no canonical manifest page exists. */
    readonly destinationIsAppRoute?: boolean;
    readonly allowsAuthShell?: boolean;
    readonly requiresSharedChrome?: boolean;
  };
  /**
   * Product evidence (JOV-6917): the canonical product-evidence component
   * this route must render. Required on product routes
   * (`isProductRouteEntry`); the product-evidence contract test renders the
   * page and fails when the declared `testId` is absent from the hero or the
   * first two top-level sections.
   */
  readonly productEvidence?: ProductEvidenceDeclaration;
  /** noindex flag — true if the route is noindex today (e.g. /ai, /demo/video). */
  readonly noindex?: boolean;
  /** Alias-of — when this route is an alias of another (e.g. /artist-profile → /artist-profiles). */
  readonly aliasOf?: string;
  /**
   * humanOptIn — required iff the route's resolved composition uses any
   * `status: 'unproven'` variant or `requires-human-opt-in` section (DX2 escape
   * hatch). The PR URL is the approval artifact (post-2026-07-06 autonomy
   * doctrine — approval artifact = PR/Linear, not a pre-merge human).
   */
  readonly humanOptIn?: {
    readonly prUrl: string;
    readonly date: string; // ISO date
  };
}

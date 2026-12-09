export type MarketingMediaRecipeFindingCode =
  | 'unknown-media-recipe'
  | 'invented-media-taste'
  | 'unapproved-export-recipe'
  | 'dark-glass-geometry-drift'
  | 'dark-glass-material-drift'
  | 'compact-glass-material-drift'
  | 'editorial-background-drift'
  | 'flowing-accent-seam-drift'
  | 'flowing-accent-bloom-drift'
  | 'unsupported-recipe-source-combination'
  | 'unapproved-media-source-input'
  | 'missing-media-source-revision'
  | 'noncanonical-media-accent'
  | 'missing-safe-area-policy'
  | 'missing-motion-fallback-policy'
  | 'unsupported-output-profile';

export interface MarketingMediaRecipeFinding {
  readonly code: MarketingMediaRecipeFindingCode;
  readonly stage: 'asset-generation' | 'adversarial-review';
  readonly subject: string;
  readonly message: string;
}

export interface MarketingMediaRecipeDecision {
  readonly recipeId: string;
  readonly inventedTaste?: boolean;
  readonly pillHeightPx?: number;
  readonly ctaHeightPx?: number;
  readonly chromeMarkPx?: number;
  readonly blurPx?: number;
  readonly saturatePercent?: number;
  readonly shellMixPercent?: number;
  readonly scrolledShellMixPercent?: number;
  readonly seamPath?: string;
  readonly seamViewBox?: string;
  readonly bloomBlurPx?: number;
  readonly bloomOpacity?: number;
  readonly bloomBackgroundToken?: string;
}

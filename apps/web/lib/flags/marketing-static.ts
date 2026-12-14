/**
 * Static-only marketing flags.
 *
 * These flags must remain build-time constants so homepage and marketing routes
 * stay fully static. Launch/core marketing ships live, not behind a flag
 * (canon/OPERATING_SYSTEM.md §1.16), so this registry is empty: a marketing
 * surface either renders unconditionally or is deleted.
 */
export const FEATURE_FLAGS = {} as const satisfies Readonly<
  Record<string, boolean>
>;

export type MarketingStaticFlagName = keyof typeof FEATURE_FLAGS;

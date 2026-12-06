/** Locked material and geometry values shared by the media recipes and existing chrome exports. */
export const MARKETING_MEDIA_RECIPE_FOUNDER_LOCK = {
  visualStandard: 'newer-hero / premium bar',
  bloomDecisionRef:
    'gbrain:design/jovie-newer-hero-bloom-b-founder-locked-2026-09-17',
  bloomLockedAt: '2026-09-17',
  bloomTreatment: 'soft optical bloom B',
  darkGlassPen: {
    headerContractId: 'GTcgO',
    masterId: 'eoUUU',
    presentation: 'marketing-glass',
    issueId: 'JOV-6179',
    lockedAt: '2026-09-11',
  },
} as const;

/**
 * Dark-glass premium bar — MarketingHeader Pen lock GTcgO → eoUUU.
 * HeaderNav.css fallback geometry is not the export recipe.
 */
export const DARK_GLASS_MEDIA_RECIPE = {
  id: 'dark-glass',
  kind: 'surface',
  source: {
    css: 'apps/web/components/site/MarketingHeader.css',
    penContractId:
      MARKETING_MEDIA_RECIPE_FOUNDER_LOCK.darkGlassPen.headerContractId,
    masterId: MARKETING_MEDIA_RECIPE_FOUNDER_LOCK.darkGlassPen.masterId,
    presentation: MARKETING_MEDIA_RECIPE_FOUNDER_LOCK.darkGlassPen.presentation,
  },
  opticalGridPx: {
    outer: 64,
    pill: 44,
    cta: 28,
    chromeMark: 20,
  },
  geometry: {
    topToken: '--space-2-5',
    topRem: 0.625,
    heightRem: 2.75,
    heightPx: 44,
    gutterToken: '--space-6',
    gutterRem: 1.5,
    ctaMinHeightRem: 1.75,
    ctaHitMinRem: 2.75,
    radius: '999px',
  },
  material: {
    shell: 'color-mix(in oklab, var(--noir-ion-shell) 82%, transparent)',
    shellScrolled:
      'color-mix(in oklab, var(--noir-ion-shell) 90%, transparent)',
    shellMixPercent: 82,
    scrolledShellMixPercent: 90,
    shellToken: '--noir-ion-shell',
    darkShellHex: '#07080A',
    darkCanvasHex: '#030406',
    borderToken: '--noir-ion-border-subtle',
    borderStrongToken: '--noir-ion-border-default',
    textToken: '--noir-ion-text-primary',
    mutedToken: '--noir-ion-text-muted',
    blurPx: 20,
    saturatePercent: 165,
    backdropFilter: 'blur(20px) saturate(165%)',
  },
  never: [
    'HeaderNav.css fallback glass (2.72rem / rgba(12,13,15,0.74) / no blur at rest)',
    'A new glass mix, blur, saturate, or pill height',
    'Light-mode glass as the marketing export default',
  ],
} as const;

/**
 * Compact glass module — the audience-pill glass at module scale
 * (artist-profile captureShared.css). The #23 reference material
 * preserved at smaller scale; clipped side panels and unrelated
 * controls are NOT inherited.
 */
export const COMPACT_GLASS_MEDIA_RECIPE = {
  id: 'compact-glass',
  kind: 'surface',
  source: {
    css: 'apps/web/components/marketing/artist-profile/captureShared.css',
    selector: '.artist-profile-audience-pill',
    issueId: 'JOV-6246',
  },
  geometry: {
    minHeightRem: 3,
    maxWidth: 'min(21rem, calc(100vw - 4rem))',
    radius: '9999px',
  },
  material: {
    shell:
      'color-mix(in oklab, var(--system-b-cinematic-black) 82%, transparent)',
    washTop:
      'color-mix(in oklab, var(--color-text-primary-token) 4%, transparent)',
    washBottom:
      'color-mix(in oklab, var(--color-text-primary-token) 1.5%, transparent)',
    text: 'color-mix(in oklab, var(--color-text-primary-token) 92%, transparent)',
    insetHighlight:
      'color-mix(in oklab, var(--color-text-primary-token) 5%, transparent)',
    insetShadow:
      'color-mix(in oklab, var(--system-b-cinematic-black) 18%, transparent)',
    dropShadow: '0 10px 24px',
    blurPx: 14,
    backdropFilter: 'blur(14px)',
    fontSizePx: 12.5,
    shellToken: '--system-b-cinematic-black',
    shellHex: '#06070A',
  },
  never: [
    'A second compact glass mix or a different blur',
    'Inheriting clipped side panels or unrelated controls from the compact reference',
    'Uniform haze or plastic volume at module scale',
  ],
} as const;

/**
 * Soft editorial background — the homepage editorial-hero light well
 * (home.css). Broad low-contrast curves, off-center illumination, dark
 * negative space; the field stays subordinate to real product content.
 */
export const SOFT_EDITORIAL_BACKGROUND_MEDIA_RECIPE = {
  id: 'soft-editorial-background',
  kind: 'background',
  source: {
    css: 'apps/web/app/(home)/home.css',
    selector: '.homepage-editorial-hero__light-well',
    component: 'apps/web/components/homepage/HomepageEditorialHero.tsx',
    issueId: 'JOV-6246',
  },
  field: {
    width: 'min(80rem, 120vw)',
    height: 'min(42rem, 62vw)',
    radius: '50%',
    light: 'color-mix(in oklab, var(--system-b-text-primary) 5%, transparent)',
    lightSoft:
      'color-mix(in oklab, var(--system-b-text-primary) 2%, transparent)',
    background:
      'radial-gradient(ellipse at center, color-mix(in oklab, var(--system-b-text-primary) 5%, transparent) 0%, color-mix(in oklab, var(--system-b-text-primary) 2%, transparent) 42%, transparent 74%)',
    centerPosition: 'top 48% / left 50% translate(-50%, -50%)',
    opacity: 0.5,
    blurToken: '--space-8',
    blurPx: 32,
  },
  underlight: {
    inset: '42% 14% auto',
    heightPercent: 48,
    background:
      'linear-gradient(180deg, color-mix(in oklab, var(--system-b-text-primary) 1.5%, transparent), transparent 88%)',
    blurToken: '--space-12',
    blurPx: 48,
  },
  never: [
    'Crossing or contradicting sweeps',
    'Aggressive diagonal bands or tactical geometry',
    'Noisy gradients or unmotivated competing glows',
    'Centering the light geometrically — off-center illumination stays',
  ],
} as const;

/**
 * Flowing-accent — homepage electric seam plus newer-hero bloom B.
 * Seam cyan stays Geist `#22C1FC`. Bloom fill stays Ion soft.
 */
export const FLOWING_ACCENT_MEDIA_RECIPE = {
  id: 'flowing-accent',
  kind: 'accent',
  source: {
    seamComponent: 'apps/web/components/marketing/MarketingElectricSeam.tsx',
    bloomCss: 'apps/web/app/(home)/home.css',
    bloomSelector: '.homepage-poster-hero__media::before',
    decisionRef: MARKETING_MEDIA_RECIPE_FOUNDER_LOCK.bloomDecisionRef,
  },
  seam: {
    viewBox: '0 0 1200 24',
    path: 'M0 12 C120 12 164 12 246 12 S382 11 480 12 S620 13 718 12 S856 11 960 12 S1090 12 1200 12',
    base: 'color-mix(in oklab, var(--system-b-text-primary) 72%, transparent)',
    glow: 'color-mix(in oklab, var(--system-b-accent-cyan) 72%, transparent)',
    spark: 'color-mix(in oklab, var(--system-b-accent-cyan) 84%, transparent)',
    core: 'color-mix(in oklab, var(--system-b-text-primary) 92%, var(--system-b-accent-cyan))',
    accentToken: '--system-b-accent-cyan',
    accentHex: '#22C1FC',
    glowBlurStdDeviation: 1.8,
    sparkBlurStdDeviation: 3.2,
    reducedMotion: 'static-glow-only',
  },
  bloom: {
    treatment: 'soft-optical-bloom-b',
    inset: '-18% 8% auto',
    height: '52%',
    radiusToken: '--radius-pill',
    backgroundToken: '--color-accent-blue-subtle',
    backgroundRgba: 'rgba(17, 175, 255, 0.12)',
    blurPx: 80,
    opacity: 0.42,
  },
  never: [
    'A second bloom layer or a different blur/opacity',
    'Rotating decorative accent hues',
    'Replacing bloom B with homepage-v2 glow-blob (accent 18% / 68%)',
    'Traveling spark under prefers-reduced-motion',
  ],
} as const;

export const MARKETING_MEDIA_RECIPES = {
  'dark-glass': DARK_GLASS_MEDIA_RECIPE,
  'compact-glass': COMPACT_GLASS_MEDIA_RECIPE,
  'soft-editorial-background': SOFT_EDITORIAL_BACKGROUND_MEDIA_RECIPE,
  'flowing-accent': FLOWING_ACCENT_MEDIA_RECIPE,
} as const;

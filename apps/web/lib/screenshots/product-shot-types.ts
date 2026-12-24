import type { ScreenshotTheme, ScreenshotViewport } from './types';

export type ProductShotFrame = 'bare' | 'window' | 'phone';

export interface ProductShotSpec {
  readonly id: string;
  readonly title: string;
  /** Visible description for assistive tech. Describe the moment, not the image. */
  readonly alt: string;
  readonly route: string;
  readonly viewport: ScreenshotViewport;
  /**
   * Exact capture size, for a shot shown narrower or wider than the named
   * viewport. The app reflows to it, so its type stays at native size.
   */
  readonly viewportSize?: { readonly width: number; readonly height: number };
  readonly theme: ScreenshotTheme;
  readonly waitFor: string;
  /**
   * Elements that make up the moment. The crop is the union of their
   * bounding boxes plus `padding`, so a shot can frame a heading and its
   * control without wrapping product markup in a capture-only element.
   */
  readonly crop: readonly string[];
  /**
   * CSS px of surrounding UI kept around the element (default 0). Per-side
   * values let a crop compensate for a heading's line-box leading so the
   * visible margins balance optically.
   */
  readonly padding?:
    | number
    | {
        readonly top: number;
        readonly right: number;
        readonly bottom: number;
        readonly left: number;
      };
  /** Clip the crop height in CSS px (keeps tall lists to one moment). */
  readonly maxHeight?: number;
  readonly frame: ProductShotFrame;
  /** Largest CSS width the shot renders at on a marketing page. */
  readonly displayWidth: number;
  /**
   * Capture device scale factor. Default 2 (the minimum); `home-hero-*`
   * shots default to 3. The image is published at exactly crop x dpr.
   */
  readonly dpr?: number;
  /** Repo-relative files whose change makes this shot stale. */
  readonly sources: readonly string[];
  /** Marketing routes that show this shot. */
  readonly placements: readonly string[];
  readonly fixedNow?: string;
  /**
   * Narrow-screen art direction: the same moment captured from the real
   * component at the mobile viewport, served below 48rem by `<ProductShot>`.
   * Use it when the desktop crop would shrink type below legibility on a
   * phone (manifest id `<id>--mobile`).
   */
  readonly mobile?: ProductShotVariantSpec;
}

export interface ProductShotVariantSpec {
  readonly route?: string;
  readonly crop: readonly string[];
  readonly padding?: ProductShotSpec['padding'];
  readonly displayWidth: number;
}

export interface ProductShotManifestEntry {
  readonly width: number;
  readonly height: number;
  readonly sourceHash: string;
  readonly specHash: string;
  readonly renderedAt: string;
  readonly sources: readonly string[];
  readonly bytes: { readonly avif: number; readonly webp: number };
  /** Capture facts; `dpr` converts intrinsic pixels back to CSS px. */
  readonly capture?: { readonly dpr: number };
}

export interface ProductShotManifest {
  readonly schema: 'jovie.product-shots/v1';
  readonly shots: Readonly<Record<string, ProductShotManifestEntry>>;
}

export interface RenderedProductShot<Id extends string> {
  readonly id: Id;
  readonly alt: string;
  readonly frame: ProductShotFrame;
  readonly avif: string;
  readonly webp: string;
  /** CSS px at `displayWidth`; intrinsic pixels are the entry's capture DPR (default 2) x. */
  readonly width: number;
  readonly height: number;
  readonly mobile: {
    readonly avif: string;
    readonly webp: string;
    readonly width: number;
    readonly height: number;
  } | null;
}

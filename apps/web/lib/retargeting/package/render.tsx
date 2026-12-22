import { type CopyFinding, lintCopy } from '@jovie/copy';
import { ImageResponse } from 'next/og';
import sharp from 'sharp';
import { HOSTNAME, STAGING_HOSTNAMES } from '@/constants/domains';
import {
  lintMarketingAsset,
  type MarketingAssetLintResult,
} from '@/lib/media/marketing-asset';
import {
  loadDMSansFont,
  loadSatoshiFont,
  toDataUrl,
} from '@/lib/share/image-utils';
import { RETARGETING_LAYOUTS, type RetargetingLayout } from '../layouts';
import { RETARGETING_BRAND, RetargetingCreative } from './creative';
import {
  bandRect,
  type CopyBand,
  candidateBands,
  centredCoverCrop,
  type HeroSubject,
  NoSafeLayoutError,
  planRetargetingLayout,
  type RetargetingLayoutPlan,
} from './plan';

/** One spec renders every retargeting placement. */
export interface RetargetingPackageSpec {
  readonly hero: {
    /** Any URL the share image loader accepts (https or data:). */
    readonly url: string;
    /**
     * Person coverage from the generation step. Defaults to `unknown`, which
     * keeps copy off the hero; a face box alone is not person coverage.
     */
    readonly subject?: HeroSubject;
  };
  readonly headline: string;
  readonly cta: {
    readonly label: string;
    /** Jovie smart link the ad points at (jov.ie or its staging hosts). */
    readonly href: string;
  };
}

export interface RenderedRetargetingCreative {
  readonly layout: RetargetingLayout;
  readonly plan: RetargetingLayoutPlan;
  readonly png: Buffer;
  readonly lint: MarketingAssetLintResult;
}

export interface RetargetingPackageResult {
  /** True when every size passes the marketing asset lint. */
  readonly ok: boolean;
  readonly creatives: readonly RenderedRetargetingCreative[];
}

export const HEADLINE_MAX_LENGTH = 60;
export const CTA_LABEL_MAX_LENGTH = 24;
const HERO_MAX_BYTES = 20 * 1024 * 1024;

export class RetargetingPackageError extends Error {
  constructor(
    message: string,
    readonly findings: readonly CopyFinding[] = []
  ) {
    super(message);
    this.name = 'RetargetingPackageError';
  }
}

/** Headline and CTA must pass the canon/VOICE.md marketing copy lint. */
export function validateRetargetingCopy(
  spec: Pick<RetargetingPackageSpec, 'headline' | 'cta'>
): { readonly ctaDisplayUrl: string } {
  const headline = spec.headline.trim();
  const label = spec.cta.label.trim();
  if (!headline || headline.length > HEADLINE_MAX_LENGTH) {
    throw new RetargetingPackageError(
      `headline must be 1-${HEADLINE_MAX_LENGTH} characters`
    );
  }
  if (!label || label.length > CTA_LABEL_MAX_LENGTH) {
    throw new RetargetingPackageError(
      `CTA label must be 1-${CTA_LABEL_MAX_LENGTH} characters`
    );
  }
  let href: URL;
  try {
    href = new URL(spec.cta.href);
  } catch {
    throw new RetargetingPackageError('CTA href must be an absolute URL');
  }
  if (href.protocol !== 'https:') {
    throw new RetargetingPackageError('CTA href must use https');
  }
  const host = href.hostname.replace(/^www\./, '');
  if (host !== HOSTNAME && !STAGING_HOSTNAMES.has(host)) {
    throw new RetargetingPackageError(
      `CTA href must be a ${HOSTNAME} smart link`
    );
  }
  const blocking = [
    ...lintCopy(headline, { register: 'jovie-marketing', headline: true })
      .blocking,
    ...lintCopy(label, { register: 'jovie-marketing' }).blocking,
  ];
  if (blocking.length > 0) {
    throw new RetargetingPackageError(
      `copy fails the marketing lint: ${blocking.map(f => `${f.rule} ("${f.match}")`).join(', ')}`,
      blocking
    );
  }
  const path = href.pathname === '/' ? '' : href.pathname;
  return { ctaDisplayUrl: `${href.host.replace(/^www\./, '')}${path}` };
}

async function loadHero(url: string): Promise<Buffer> {
  const dataUrl = await toDataUrl(url, HERO_MAX_BYTES);
  if (!dataUrl) {
    throw new RetargetingPackageError('hero image could not be loaded');
  }
  const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
  // Bake EXIF orientation in so crops use displayed axes.
  return sharp(Buffer.from(encoded, 'base64')).rotate().png().toBuffer();
}

const BUSYNESS_SCALE = 8;

/** Mean luminance gradient per candidate band over the centered crop. */
async function measureBusyness(
  hero: Buffer,
  layout: RetargetingLayout,
  crop: RetargetingLayoutPlan['crop']
): Promise<Partial<Record<CopyBand, number>>> {
  const width = Math.round(layout.width / BUSYNESS_SCALE);
  const height = Math.round(layout.height / BUSYNESS_SCALE);
  const gray = await sharp(hero)
    .extract({
      left: crop.x,
      top: crop.y,
      width: crop.width,
      height: crop.height,
    })
    .resize(width, height, { fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer();
  const result: Partial<Record<CopyBand, number>> = {};
  for (const band of candidateBands(layout)) {
    const rect = bandRect(layout, band);
    const x0 = Math.floor(rect.x / BUSYNESS_SCALE);
    const y0 = Math.floor(rect.y / BUSYNESS_SCALE);
    const x1 = Math.min(
      width - 1,
      Math.ceil((rect.x + rect.width) / BUSYNESS_SCALE)
    );
    const y1 = Math.min(
      height - 1,
      Math.ceil((rect.y + rect.height) / BUSYNESS_SCALE)
    );
    let sum = 0;
    let count = 0;
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const v = gray[y * width + x];
        sum +=
          Math.abs(v - gray[y * width + x + 1]) +
          Math.abs(v - gray[(y + 1) * width + x]);
        count += 1;
      }
    }
    result[band] = count > 0 ? sum / count : Number.POSITIVE_INFINITY;
  }
  return result;
}

const SCRIM_AXIS: Readonly<
  Record<CopyBand, { x1: number; y1: number; x2: number; y2: number }>
> = {
  top: { x1: 0, y1: 0, x2: 0, y2: 1 },
  bottom: { x1: 0, y1: 1, x2: 0, y2: 0 },
  left: { x1: 0, y1: 0, x2: 1, y2: 0 },
  right: { x1: 1, y1: 0, x2: 0, y2: 0 },
};

/**
 * Ink scrim behind overlay copy, from the canvas edge to transparent at the
 * band's inner edge. Baked into the hero raster; it never reaches the subject
 * because the plan keeps the backdrop clear of it.
 */
function scrimSvg(plan: RetargetingLayoutPlan): Buffer {
  const { x1, y1, x2, y2 } = SCRIM_AXIS[plan.band];
  const ink = RETARGETING_BRAND.ink;
  const { x, y, width, height } = plan.backdrop;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${plan.width}" height="${plan.height}"><defs><linearGradient id="s" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${ink}" stop-opacity="0.88"/><stop offset="0.55" stop-color="${ink}" stop-opacity="0.72"/><stop offset="1" stop-color="${ink}" stop-opacity="0"/></linearGradient></defs><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="url(#s)"/></svg>`
  );
}

async function planFor(
  hero: Buffer,
  source: { width: number; height: number },
  layout: RetargetingLayout,
  subject: HeroSubject
): Promise<RetargetingLayoutPlan> {
  try {
    if (subject.kind === 'person') {
      return planRetargetingLayout({ layout, source, subject });
    }
    const busyness = await measureBusyness(
      hero,
      layout,
      centredCoverCrop(layout, source)
    );
    return planRetargetingLayout({ layout, source, subject, busyness });
  } catch (error) {
    if (error instanceof NoSafeLayoutError) {
      throw new RetargetingPackageError(error.message);
    }
    throw error;
  }
}

/**
 * Render the hero, headline and CTA into all four retargeting sizes with the
 * next/og pipeline, then run the marketing asset lint on every PNG.
 */
export async function renderRetargetingPackage(
  spec: RetargetingPackageSpec
): Promise<RetargetingPackageResult> {
  const { ctaDisplayUrl } = validateRetargetingCopy(spec);
  const [hero, satoshi, dmSans] = await Promise.all([
    loadHero(spec.hero.url),
    loadSatoshiFont(),
    loadDMSansFont(),
  ]);
  const meta = await sharp(hero).metadata();
  const source = { width: meta.width ?? 0, height: meta.height ?? 0 };
  if (source.width <= 0 || source.height <= 0) {
    throw new RetargetingPackageError('hero image has no dimensions');
  }
  const fonts = [
    {
      name: 'Satoshi',
      data: satoshi,
      weight: 700 as const,
      style: 'normal' as const,
    },
    {
      name: 'DM Sans',
      data: dmSans,
      weight: 400 as const,
      style: 'normal' as const,
    },
  ];

  const creatives: RenderedRetargetingCreative[] = [];
  for (const layout of RETARGETING_LAYOUTS) {
    const plan = await planFor(
      hero,
      source,
      layout,
      spec.hero.subject ?? { kind: 'unknown' }
    );
    const heroBytes = await sharp(hero)
      .extract({
        left: plan.crop.x,
        top: plan.crop.y,
        width: plan.crop.width,
        height: plan.crop.height,
      })
      .resize(plan.hero.width, plan.hero.height, { fit: 'fill' })
      .composite(
        plan.mode === 'overlay'
          ? [{ input: scrimSvg(plan), left: 0, top: 0 }]
          : []
      )
      .png()
      .toBuffer();
    const response = new ImageResponse(
      <RetargetingCreative
        plan={plan}
        heroDataUrl={`data:image/png;base64,${heroBytes.toString('base64')}`}
        headline={spec.headline.trim()}
        ctaLabel={spec.cta.label.trim()}
        ctaDisplayUrl={ctaDisplayUrl}
      />,
      { width: layout.width, height: layout.height, fonts }
    );
    const png = Buffer.from(await response.arrayBuffer());
    const lint = await lintMarketingAsset({
      bytes: png,
      fileName: `retargeting-${layout.key}-${layout.width}x${layout.height}.png`,
      mimeType: 'image/png',
      kind: 'retargeting-creative',
      title: spec.headline,
    });
    const sizeViolations =
      lint.width === layout.width && lint.height === layout.height
        ? []
        : [
            {
              rule: 'aspect' as const,
              message: `rendered ${lint.width}x${lint.height}, expected ${layout.width}x${layout.height}`,
            },
          ];
    creatives.push({
      layout,
      plan,
      png,
      lint:
        sizeViolations.length > 0
          ? {
              ...lint,
              ok: false,
              violations: [...lint.violations, ...sizeViolations],
            }
          : lint,
    });
  }

  return { ok: creatives.every(c => c.lint.ok), creatives };
}

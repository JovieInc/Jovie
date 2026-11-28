import 'server-only';

import { put } from '@vercel/blob';
import sharp from 'sharp';
import { uploadBufferToBlob } from '@/app/api/images/upload/lib/blob-upload';
import { PROCESSING_TIMEOUT_MS } from '@/app/api/images/upload/lib/constants';
import { isBlobStorageConfigured } from '@/lib/blob-config';
import { env } from '@/lib/env-server';
import { withTimeout } from '@/lib/resilience/primitives';
import { logger } from '@/lib/utils/logger';
import { renderFashionPrint } from './fashion-print';
import { assessMerchPhrase } from './phrase-wearability';
import type { FashionPrintLayoutKey } from './reference-library';
import type { MerchDesignLane } from './types';

const PRINT_WIDTH = 4500;
const PRINT_HEIGHT = 5400;
const MOCKUP_WIDTH = 1800;
const MOCKUP_HEIGHT = 2200;

const PRINT_CHEST_REGION = {
  left: 450,
  top: 420,
  width: 3600,
  height: 4300,
} as const;

/**
 * Chest print boxes on the instant mockup, at real proportions: a medium tee
 * body is about 20 inches across (820px here), so the 12 inch print area is
 * about 490px wide and starts about 3 inches under the collar.
 */
const SHIRT_CHEST = {
  left: 654,
  top: 660,
  width: 492,
  height: 588,
} as const;

const HOODIE_CHEST = {
  left: 680,
  top: 640,
  width: 440,
  height: 525,
} as const;

const HAT_FRONT = {
  left: 680,
  top: 720,
  width: 440,
  height: 300,
} as const;

function fallbackBlobUrl(path: string): string {
  return `https://blob.vercel-storage.com/${path}`;
}

async function uploadPublicBuffer(params: {
  readonly path: string;
  readonly buffer: Buffer;
  readonly contentType: string;
}): Promise<string> {
  if (!isBlobStorageConfigured()) {
    if (env.NODE_ENV === 'production') {
      throw new TypeError('Blob storage not configured');
    }
    logger.warn(
      '[merch] Blob storage not configured; returning development URL',
      {
        path: params.path,
      }
    );
    return fallbackBlobUrl(params.path);
  }

  const blobUrl = await withTimeout(
    uploadBufferToBlob(put, params.path, params.buffer, params.contentType),
    {
      timeoutMs: PROCESSING_TIMEOUT_MS,
      context: 'Blob upload',
    }
  );

  if (!blobUrl.startsWith('https://')) {
    throw new TypeError('Invalid blob URL returned from storage');
  }

  return blobUrl;
}

/** Which fashion layout each legacy design lane is set in. */
export const MERCH_LANE_LAYOUTS: Record<
  MerchDesignLane,
  FashionPrintLayoutKey
> = {
  band_tour_uniform: 'slogan_stack',
  fashion_graphic_item: 'editorial_chest',
  artist_world_artifact: 'souvenir_script',
};

/**
 * The deterministic print for the type-only merch path (JOV-2894): the
 * verified phrase set as fashion type, the artist as a small credit, nothing
 * else on the shirt. A phrase too weak to be the whole shirt is set as a quiet
 * chest print instead of a slogan. Exported so offline tooling (the Instant
 * Merch marketing-proof generator) renders exactly what the product renders.
 */
export async function renderMerchLanePrint(params: {
  readonly artistName: string;
  readonly phrase: string | null;
  readonly lane: MerchDesignLane;
}): Promise<Buffer> {
  const phraseTier = params.phrase
    ? assessMerchPhrase(params.phrase, { artistName: params.artistName }).tier
    : null;
  const preferred = MERCH_LANE_LAYOUTS[params.lane];
  const layout =
    phraseTier === 'support' && preferred !== 'editorial_chest'
      ? 'editorial_chest'
      : preferred;
  const { png } = await renderFashionPrint({
    layout,
    phrase: phraseTier === 'skip' ? null : params.phrase,
    artistName: params.artistName,
    phraseTier: phraseTier === 'skip' ? null : phraseTier,
    accent: layout === 'souvenir_script' ? 'pulse' : null,
  });
  return png;
}

function productFamily(
  productType: string | null | undefined
): 'tee' | 'hoodie' | 'hat' {
  const normalized = productType?.toLowerCase() ?? '';
  if (normalized.includes('hoodie') || normalized.includes('sweatshirt')) {
    return 'hoodie';
  }
  if (
    normalized.includes('hat') ||
    normalized.includes('cap') ||
    normalized.includes('beanie')
  ) {
    return 'hat';
  }
  return 'tee';
}

function printRegionForProduct(productType: string | null | undefined) {
  switch (productFamily(productType)) {
    case 'hoodie':
      return HOODIE_CHEST;
    case 'hat':
      return HAT_FRONT;
    case 'tee':
      return SHIRT_CHEST;
  }
}

const TEE_SVG = [
  '<g transform="translate(0 190)">',
  '<defs><linearGradient id="teeShade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c1c1d"/><stop offset=".55" stop-color="#121213"/><stop offset="1" stop-color="#0b0b0c"/></linearGradient></defs>',
  '<path d="M770 330 C820 300 980 300 1030 330 L1012 352 C960 340 840 340 788 352 Z" fill="#070708"/>',
  '<path d="M770 330 C830 405 970 405 1030 330 L1150 362 L1372 432 C1470 520 1545 610 1592 702 L1452 802 L1312 724 C1314 1000 1318 1280 1322 1540 Q900 1576 478 1540 C482 1280 486 1000 488 724 L348 802 L208 702 C255 610 330 520 428 432 L650 362 Z" fill="url(#teeShade)" stroke="#050505" stroke-width="6"/>',
  '<path d="M770 330 C830 405 970 405 1030 330" fill="none" stroke="#262628" stroke-width="22" stroke-linecap="round"/>',
  '<path d="M428 432 C470 540 486 640 488 724 M1372 432 C1330 540 1314 640 1312 724" fill="none" stroke="#1f1f21" stroke-width="6"/>',
  '<path d="M262 742 L382 826 M1538 742 L1418 826 M480 1508 Q900 1542 1320 1508" fill="none" stroke="#1f1f21" stroke-width="5"/>',
  '<path d="M560 1060 C590 1240 584 1360 562 1480 M1240 1100 C1214 1260 1222 1380 1248 1490" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="18" stroke-linecap="round"/>',
  '</g>',
].join('');

function garmentSvgForProduct(productType: string | null | undefined): string {
  switch (productFamily(productType)) {
    case 'hoodie':
      return '<path d="M690 470 C620 80 1180 80 1110 470 L1030 540 C990 440 810 440 770 540 Z" fill="#111" stroke="#050505" stroke-width="8"/><path d="M560 260 L720 420 H1080 L1240 260 L1560 420 L1390 760 L1260 690 V1880 H540 V690 L410 760 L240 420 Z" fill="#111" stroke="#050505" stroke-width="8"/><path d="M720 420 C780 560 1020 560 1080 420" fill="none" stroke="#242424" stroke-width="16"/><path d="M742 422 C710 580 640 690 570 790 M1058 422 C1090 580 1160 690 1230 790" fill="none" stroke="#2f2f2f" stroke-width="12"/><path d="M810 500 L780 810 M990 500 L1020 810" fill="none" stroke="#d8d8d2" stroke-width="8"/><path d="M690 1320 H1110 L1200 1570 H600 Z" fill="none" stroke="#242424" stroke-width="14"/>';
    case 'hat':
      return '<path d="M420 770 C480 480 1320 480 1380 770 L1380 920 H420 Z" fill="#111" stroke="#050505" stroke-width="8"/><path d="M660 775 C760 915 1040 915 1140 775" fill="none" stroke="#242424" stroke-width="16"/><path d="M610 930 C820 1030 1210 1010 1510 910 C1390 1120 650 1130 300 950 Z" fill="#0b0b0c" stroke="#050505" stroke-width="8"/>';
    case 'tee':
      return TEE_SVG;
  }
}

function buildBlankGarmentSvg(productType: string | null | undefined): Buffer {
  const garment = garmentSvgForProduct(productType);

  return Buffer.from(`<svg width="${MOCKUP_WIDTH}" height="${MOCKUP_HEIGHT}" viewBox="0 0 ${MOCKUP_WIDTH} ${MOCKUP_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${MOCKUP_WIDTH}" height="${MOCKUP_HEIGHT}" fill="#f4f2ed"/>
    <rect x="120" y="120" width="1560" height="1960" rx="48" fill="#fbfaf7" stroke="#dedbd1" stroke-width="4"/>
    ${garment}
  </svg>`);
}

function isLegacyPrintSheet(width: number, height: number): boolean {
  return width >= PRINT_WIDTH && height >= PRINT_HEIGHT;
}

/**
 * Composites print artwork onto a product-aware garment template.
 *
 * Legacy deterministic print sheets are 4500×5400 with content in
 * PRINT_CHEST_REGION. Generated graphics are full-bleed (typically 1024²)
 * alpha PNGs — extracting the sheet region from those drops the design
 * and yields a blank garment.
 */
export async function renderMockup(
  printFile: Buffer,
  productType?: string | null
): Promise<Buffer> {
  const productPrintRegion = printRegionForProduct(productType);
  const garmentBuffer = await sharp(buildBlankGarmentSvg(productType))
    .png()
    .toBuffer();

  const sourceMeta = await sharp(printFile).metadata();
  const sourceWidth = sourceMeta.width ?? 0;
  const sourceHeight = sourceMeta.height ?? 0;
  const printSource = isLegacyPrintSheet(sourceWidth, sourceHeight)
    ? sharp(printFile).extract(PRINT_CHEST_REGION)
    : sharp(printFile);

  const croppedPrint = await printSource
    .resize(productPrintRegion.width, productPrintRegion.height, {
      fit: 'inside',
      withoutEnlargement: false,
    })
    .png()
    .toBuffer();

  const printMeta = await sharp(croppedPrint).metadata();
  const printWidth = printMeta.width ?? productPrintRegion.width;
  const printHeight = printMeta.height ?? productPrintRegion.height;
  const left =
    productPrintRegion.left +
    Math.round((productPrintRegion.width - printWidth) / 2);
  const top =
    productPrintRegion.top +
    Math.round((productPrintRegion.height - printHeight) / 2);

  return sharp(garmentBuffer)
    .composite([{ input: croppedPrint, top, left, blend: 'over' }])
    .jpeg({ quality: 88 })
    .toBuffer();
}

async function persistPrintAndMockup(params: {
  readonly profileId: string;
  readonly generationId: string;
  readonly optionId: string;
  readonly printFile: Buffer;
  readonly productType?: string | null;
}): Promise<{ readonly printFileUrl: string; readonly mockupUrl: string }> {
  const mockup = await renderMockup(params.printFile, params.productType);
  const basePath = `merch/generated/${params.profileId}/${params.generationId}/${params.optionId}`;
  const [printFileUrl, mockupUrl] = await Promise.all([
    uploadPublicBuffer({
      path: `${basePath}-print.png`,
      buffer: params.printFile,
      contentType: 'image/png',
    }),
    uploadPublicBuffer({
      path: `${basePath}-mockup.jpg`,
      buffer: mockup,
      contentType: 'image/jpeg',
    }),
  ]);

  return { printFileUrl, mockupUrl };
}

export async function createMerchArtwork(params: {
  readonly profileId: string;
  readonly generationId: string;
  readonly optionId: string;
  readonly artistName: string;
  /** Card name only; never printed. */
  readonly designName: string;
  /** The verified phrase printed on the shirt; null prints the name alone. */
  readonly phrase: string | null;
  readonly lane: MerchDesignLane;
  readonly concept: string;
  readonly productType?: string | null;
}): Promise<{ readonly printFileUrl: string; readonly mockupUrl: string }> {
  const printFile = await renderMerchLanePrint(params);
  return persistPrintAndMockup({
    profileId: params.profileId,
    generationId: params.generationId,
    optionId: params.optionId,
    printFile,
    productType: params.productType,
  });
}

/** Composites a generated alpha print graphic onto the garment and uploads both. */
export async function createGeneratedMerchArtwork(params: {
  readonly profileId: string;
  readonly generationId: string;
  readonly optionId: string;
  readonly printFile: Buffer;
  readonly productType?: string | null;
}): Promise<{ readonly printFileUrl: string; readonly mockupUrl: string }> {
  return persistPrintAndMockup(params);
}

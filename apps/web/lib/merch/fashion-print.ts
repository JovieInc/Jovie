import 'server-only';

/**
 * Renders fashion merch prints: the deterministic type stage the image
 * generator relies on. The phrase and credit are set in real fonts by
 * next/og (satori + resvg); an optional illustration is composited underneath
 * with sharp. Output is a transparent 4500x5400 PNG, the print file itself.
 *
 * Every print is checked twice before anyone sees it: the plan (what is on the
 * shirt, how big, which ink) and the rendered pixels (transparent ground, ink
 * inside the chest area, a wearable amount of ink).
 *
 * @see ./fashion-print-layout.ts — the layouts and their element trees
 * @see ./print-quality.ts — the quality gate
 */

import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { ReactElement } from 'react';
import sharp from 'sharp';
import { resolveAppPath } from '@/lib/filesystem-paths';
import type { MerchFontKey } from './fashion-font-metrics';
import {
  buildFashionTypeLayer,
  FASHION_PRINT_FONT_FAMILIES,
  FASHION_PRINT_HEIGHT,
  FASHION_PRINT_SAFE_AREA,
  FASHION_PRINT_WIDTH,
  type FashionPrintInput,
  type FashionPrintPlan,
  planFashionPrint,
} from './fashion-print-layout';
import type { MerchPhraseTier } from './phrase-wearability';
import {
  checkFashionPrintPixels,
  checkFashionPrintPlan,
  type MerchPrintPixelStats,
} from './print-quality';

const FONT_FILES: Record<MerchFontKey, string> = {
  anton: 'merch/Anton-Regular.ttf',
  dmSerifItalic: 'merch/DMSerifDisplay-Italic.ttf',
  yellowtail: 'merch/Yellowtail-Regular.ttf',
  interSemiBold: 'Inter-SemiBold.ttf',
};

type LoadedFont = {
  readonly name: string;
  readonly data: ArrayBuffer;
  readonly weight: 400;
  readonly style: 'normal';
};

let fontsPromise: Promise<readonly LoadedFont[]> | null = null;

function loadFonts(): Promise<readonly LoadedFont[]> {
  fontsPromise ??= Promise.all(
    (Object.keys(FONT_FILES) as MerchFontKey[]).map(async key => {
      const buffer = await fs.readFile(
        join(resolveAppPath('public', 'fonts'), FONT_FILES[key])
      );
      return {
        name: FASHION_PRINT_FONT_FAMILIES[key],
        data: Uint8Array.from(buffer).buffer,
        weight: 400 as const,
        style: 'normal' as const,
      };
    })
  ).catch(error => {
    fontsPromise = null;
    throw error;
  });
  return fontsPromise;
}

export class MerchPrintQualityError extends Error {
  constructor(readonly failures: readonly string[]) {
    super(`Merch print failed the quality bar: ${failures.join('; ')}`);
    this.name = 'MerchPrintQualityError';
  }
}

async function renderTypeLayer(plan: FashionPrintPlan): Promise<Buffer> {
  const response = new ImageResponse(
    buildFashionTypeLayer(plan) as unknown as ReactElement,
    {
      width: FASHION_PRINT_WIDTH,
      height: FASHION_PRINT_HEIGHT,
      fonts: [...(await loadFonts())],
    }
  );
  return Buffer.from(await response.arrayBuffer());
}

/** Reads the facts the pixel check needs from a rendered print. */
export async function measureFashionPrintPixels(
  png: Buffer
): Promise<MerchPrintPixelStats> {
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .extractChannel(3)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const scaleX = width / FASHION_PRINT_WIDTH;
  const scaleY = height / FASHION_PRINT_HEIGHT;
  const safe = {
    left: Math.floor(FASHION_PRINT_SAFE_AREA.left * scaleX),
    top: Math.floor(FASHION_PRINT_SAFE_AREA.top * scaleY),
    right: Math.ceil(
      (FASHION_PRINT_SAFE_AREA.left + FASHION_PRINT_SAFE_AREA.width) * scaleX
    ),
    bottom: Math.ceil(
      (FASHION_PRINT_SAFE_AREA.top + FASHION_PRINT_SAFE_AREA.height) * scaleY
    ),
  };
  const visible = (x: number, y: number) => (data[y * width + x] ?? 0) > 24;

  let inside = 0;
  let outside = 0;
  // Sample every 4th pixel: plenty for a coverage ratio at print resolution.
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      if (!visible(x, y)) continue;
      if (
        x >= safe.left &&
        x < safe.right &&
        y >= safe.top &&
        y < safe.bottom
      ) {
        inside++;
      } else {
        outside++;
      }
    }
  }
  const safeSamples =
    Math.ceil((safe.right - safe.left) / 4) *
    Math.ceil((safe.bottom - safe.top) / 4);

  return {
    cornersTransparent: [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
    ].every(([x, y]) => !visible(x!, y!)),
    inkCoverage: safeSamples > 0 ? inside / safeSamples : 0,
    inkOutsideSafeArea: outside,
  };
}

/**
 * Renders a checked fashion print. Throws MerchPrintQualityError when the plan
 * or the rendered pixels miss the bar, so a weak print never reaches a card.
 */
export async function renderFashionPrint(
  input: FashionPrintInput & {
    readonly graphic?: Buffer | null;
    readonly phraseTier: MerchPhraseTier | null;
  }
): Promise<{ readonly png: Buffer; readonly plan: FashionPrintPlan }> {
  const plan = planFashionPrint({
    ...input,
    hasGraphic: Boolean(input.graphic),
  });
  const planCheck = checkFashionPrintPlan(plan, {
    phraseTier: input.phraseTier,
  });
  if (!planCheck.passed) throw new MerchPrintQualityError(planCheck.failures);

  const layers: sharp.OverlayOptions[] = [];
  if (input.graphic && plan.graphic) {
    const graphic = await sharp(input.graphic)
      .resize(plan.graphic.size, plan.graphic.size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
        kernel: 'lanczos3',
      })
      .png()
      .toBuffer();
    layers.push({
      input: graphic,
      top: plan.graphic.top,
      left: Math.round((FASHION_PRINT_WIDTH - plan.graphic.size) / 2),
    });
  }
  layers.push({ input: await renderTypeLayer(plan), top: 0, left: 0 });

  const png = await sharp({
    create: {
      width: FASHION_PRINT_WIDTH,
      height: FASHION_PRINT_HEIGHT,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(layers)
    .png()
    .toBuffer();

  const pixelCheck = checkFashionPrintPixels(
    await measureFashionPrintPixels(png)
  );
  if (!pixelCheck.passed) throw new MerchPrintQualityError(pixelCheck.failures);

  return { png, plan };
}

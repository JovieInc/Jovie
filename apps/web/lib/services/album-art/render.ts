import 'server-only';

import sharp, { type OverlayOptions } from 'sharp';
import { resolveAppPath } from '@/lib/filesystem-paths';
import type { AlbumArtStylePreset } from './types';

const COVER_SIZE = 3000;
const PREVIEW_SIZE = 1000;
const MARGIN = 220;
const TEXT_WIDTH = COVER_SIZE - MARGIN * 2;
const CENTER_WIDTH = 2200;
const TITLE_MAX_HEIGHT = 1300;
const TITLE_MAX_CHARS = 140;
const TITLE_ARTIST_GAP = 110;

/**
 * The words are drawn with this file, never with a system font: the deployed
 * server has none, so a font named by family alone comes out as dashes.
 */
const COVER_FONT = 'Satoshi Variable Bold';
const COVER_FONT_FILE = resolveAppPath('public', 'fonts', 'Satoshi-Bold.ttf');

/** Scripts the cover font can draw. Anything else would come out as boxes. */
const DRAWABLE_TEXT =
  /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u;
const EMOJI = /\p{Extended_Pictographic}/u;

interface TextLayer {
  readonly input: Buffer;
  readonly width: number;
  readonly height: number;
}

function escapeMarkup(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function canDrawOnCover(value: string): boolean {
  return (
    value.trim().length > 0 && DRAWABLE_TEXT.test(value) && !EMOJI.test(value)
  );
}

async function drawText(params: {
  readonly text: string;
  readonly size: number;
  readonly color: string;
  readonly align: 'left' | 'centre';
}): Promise<TextLayer> {
  // Pango counts letter spacing in 1024ths of a point. Big type sits tighter.
  const tracking = -Math.round(params.size * 0.02 * 1024);
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${params.color}" letter_spacing="${tracking}" line_height="0.94">${escapeMarkup(params.text)}</span>`,
      font: `${COVER_FONT} ${params.size}`,
      fontfile: COVER_FONT_FILE,
      // At 72 dpi a point is a pixel, so sizes are pixels on the cover.
      dpi: 72,
      rgba: true,
      width: params.align === 'centre' ? CENTER_WIDTH : TEXT_WIDTH,
      align: params.align,
      wrap: 'word-char',
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
}

/** Longer than any title a cover can show, and short enough to measure. */
function clipTitle(title: string): string {
  if (title.length <= TITLE_MAX_CHARS) return title;
  const clipped = title.slice(0, TITLE_MAX_CHARS);
  return `${clipped.slice(0, clipped.lastIndexOf(' ')).trimEnd() || clipped}…`;
}

/** Largest size that fits. A title too long at the smallest size is cut short. */
async function drawTitle(
  title: string,
  style: AlbumArtStylePreset,
  align: 'left' | 'centre'
): Promise<TextLayer> {
  const { titleMaxSize, titleMinSize, textColor } = style.overlayTheme;
  const longestWord = Math.max(...title.split(/\s+/).map(word => word.length));
  // A bold letter is about 0.62 of its size wide, so no word is split in two.
  const wordFit = Math.floor(TEXT_WIDTH / (Math.max(longestWord, 1) * 0.62));
  let size = Math.max(titleMinSize, Math.min(titleMaxSize, wordFit));
  let layer = await drawText({ text: title, size, color: textColor, align });
  while (layer.height > TITLE_MAX_HEIGHT && size > titleMinSize) {
    size = Math.max(titleMinSize, Math.floor(size * 0.88));
    layer = await drawText({ text: title, size, color: textColor, align });
  }
  let words = title.split(/\s+/);
  while (layer.height > TITLE_MAX_HEIGHT && words.length > 1) {
    words = words.slice(0, Math.max(1, Math.floor(words.length * 0.85)));
    layer = await drawText({
      text: `${words.join(' ')}…`,
      size,
      color: textColor,
      align,
    });
  }
  return layer;
}

function buildScrim(style: AlbumArtStylePreset): Buffer {
  const { layout, scrim } = style.overlayTheme;
  const gradient =
    layout === 'center'
      ? `<radialGradient id="scrim" cx="50%" cy="50%" r="75%"><stop offset="0%" stop-color="#000" stop-opacity="${scrim}"/><stop offset="100%" stop-color="#000" stop-opacity="${scrim * 0.4}"/></radialGradient>`
      : `<linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="35%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${scrim}"/></linearGradient>`;
  return Buffer.from(
    `<svg width="${COVER_SIZE}" height="${COVER_SIZE}" xmlns="http://www.w3.org/2000/svg"><defs>${gradient}</defs><rect width="100%" height="100%" fill="url(#scrim)"/></svg>`
  );
}

async function buildLayers(params: {
  readonly releaseTitle: string;
  readonly artistName: string;
  readonly style: AlbumArtStylePreset;
}): Promise<OverlayOptions[]> {
  const { layout, artistSize, textColor } = params.style.overlayTheme;
  const align = layout === 'center' ? 'centre' : 'left';
  const title = clipTitle(params.releaseTitle.trim());
  const artist = params.artistName.trim();
  const drawn: TextLayer[] = [];
  if (canDrawOnCover(title)) {
    drawn.push(await drawTitle(title, params.style, align));
  }
  if (canDrawOnCover(artist)) {
    drawn.push(
      await drawText({
        text: artist,
        size: artistSize,
        color: textColor,
        align,
      })
    );
  }
  // A picture with no words is a real cover. A picture with boxes isn't.
  if (drawn.length === 0) return [];

  const height =
    drawn.reduce((sum, layer) => sum + layer.height, 0) +
    TITLE_ARTIST_GAP * (drawn.length - 1);
  let top = Math.round(
    layout === 'center'
      ? (COVER_SIZE - height) / 2
      : COVER_SIZE - MARGIN - height
  );
  const layers: OverlayOptions[] = [{ input: buildScrim(params.style) }];
  for (const layer of drawn) {
    layers.push({
      input: layer.input,
      top,
      left:
        layout === 'center'
          ? Math.round((COVER_SIZE - layer.width) / 2)
          : MARGIN,
    });
    top += layer.height + TITLE_ARTIST_GAP;
  }
  return layers;
}

export async function renderAlbumArtCandidate(params: {
  readonly background: Buffer;
  readonly releaseTitle: string;
  readonly artistName: string;
  readonly style: AlbumArtStylePreset;
}): Promise<{ readonly fullRes: Buffer; readonly preview: Buffer }> {
  const base = await sharp(params.background, { failOn: 'none' })
    .rotate()
    .resize(COVER_SIZE, COVER_SIZE, { fit: 'cover' })
    .toColourspace('srgb')
    .toBuffer();

  const fullRes = await sharp(base)
    .composite(await buildLayers(params))
    .jpeg({ quality: 92 })
    .toBuffer();

  const preview = await sharp(fullRes)
    .resize(PREVIEW_SIZE, PREVIEW_SIZE, { fit: 'cover' })
    .jpeg({ quality: 84 })
    .toBuffer();

  return { fullRes, preview };
}

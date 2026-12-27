import { type AdSizeKey, adSize } from './sizes';
import type {
  BrandPack,
  CampaignBrief,
  EndSlideRule,
  FontSpec,
  MessageSlide,
  PhotoRef,
  RecordSlide,
  RotationVariant,
} from './types';
import { assertValidBrief } from './validate';

export interface RenderAdOptions {
  readonly size?: AdSizeKey;
  /** Which rotation variant to render; wraps around the rotation. */
  readonly variantIndex?: number;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const px = (value: number) => `${Math.round(value * 100) / 100}px`;

const cssFamily = (font: FontSpec) => font.family.replace(/[^\w -]/g, '');

function fontFace(font: FontSpec): string {
  if (!font.src) return '';
  const src = font.src.replace(/["'\\<>\s]/g, '');
  return `@font-face{font-family:'${cssFamily(font)}';src:url('${src}');font-display:block;}`;
}

/** Single-quoted so it can sit inside a double-quoted style attribute. */
function fontStack(font: FontSpec): string {
  return `'${cssFamily(font)}',system-ui,sans-serif`;
}

function documentHtml(
  pack: BrandPack,
  width: number,
  height: number,
  background: string,
  body: string
): string {
  const css = [
    fontFace(pack.fonts.display),
    fontFace(pack.fonts.text),
    `*{box-sizing:border-box;margin:0;padding:0}`,
    `html,body{width:${width}px;height:${height}px;overflow:hidden;background:${background}}`,
    `body{position:relative;font-family:${fontStack(pack.fonts.text)};-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}`,
  ].join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><style>${css}</style></head><body>${body}</body></html>`;
}

/** The 4:5 composition fitted and centred inside any placement. */
function stage(width: number, height: number) {
  const unit = Math.min(width, height / 1.25);
  return {
    unit,
    left: (width - unit) / 2,
    top: (height - unit * 1.25) / 2,
  };
}

function renderRecord(
  slide: RecordSlide,
  variant: RotationVariant,
  pack: BrandPack,
  width: number,
  height: number
): string {
  const t = pack.record;
  const { unit: u, left, top } = stage(width, height);
  const photo: PhotoRef | undefined =
    slide.photo === null ? undefined : variant.photos[slide.photo];
  const fade = `linear-gradient(to bottom,transparent ${t.fadeStart * 100}%,${t.background} ${t.fadeEnd * 100}%)`;
  const square = photo
    ? `<img src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.alt)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block">`
    : '';
  const time = slide.time
    ? `<div data-role="time" style="position:absolute;left:${px(t.sideMargin * u)};top:${px(t.timeTop * u)};font-family:${fontStack(pack.fonts.display)};font-size:${px(t.timeSize * u)};line-height:1;letter-spacing:${t.timeLetterSpacingEm}em;color:${t.valueColor};white-space:nowrap">${escapeHtml(slide.time)}</div>`
    : '';
  const lines = slide.lines
    .map((line, i) => {
      const y = px((t.linesTop + t.lineGap * i) * u);
      const style = `position:absolute;top:${y};font-size:${px(t.lineSize * u)};line-height:1;white-space:nowrap`;
      return `<div data-role="label" style="${style};left:${px(t.sideMargin * u)};color:${t.labelColor}">${escapeHtml(line.label)}</div><div data-role="value" style="${style};left:${px((t.sideMargin + t.valueOffset) * u)};color:${t.valueColor}">${escapeHtml(line.value)}</div>`;
    })
    .join('');
  const body = `<div data-slide="record" style="position:absolute;left:${px(left)};top:${px(top)};width:${px(u)};height:${px(u * 1.25)}"><div style="position:absolute;left:0;top:0;width:${px(u)};height:${px(u)};overflow:hidden;background:${photo ? t.background : t.emptyPhotoColor}">${square}<div style="position:absolute;inset:0;background:${fade}"></div></div>${time}${lines}</div>`;
  return documentHtml(pack, width, height, t.background, body);
}

function centredText(
  lines: readonly string[],
  pack: BrandPack,
  width: number,
  height: number,
  style: {
    background: string;
    color: string;
    sizePct: number;
    letterSpacingEm: number;
    weight: number;
    lineHeight: number;
  },
  role: string
): string {
  const inner = lines
    .map(line => `<div style="white-space:nowrap">${escapeHtml(line)}</div>`)
    .join('');
  const body = `<div data-slide="${role}" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-family:${fontStack(pack.fonts.display)};font-size:${px(style.sizePct * width)};line-height:${style.lineHeight};letter-spacing:${style.letterSpacingEm}em;font-weight:${style.weight};color:${style.color}">${inner}</div>`;
  return documentHtml(pack, width, height, style.background, body);
}

function renderMessage(
  slide: MessageSlide,
  brief: CampaignBrief,
  pack: BrandPack,
  width: number,
  height: number
): string {
  const m = pack.message;
  return centredText(
    slide.lines ?? brief.headline,
    pack,
    width,
    height,
    { ...m, sizePct: slide.sizePct ?? m.sizePct },
    'message'
  );
}

function renderEnd(
  rule: EndSlideRule,
  pack: BrandPack,
  width: number,
  height: number
): string {
  return centredText(
    [rule.text],
    pack,
    width,
    height,
    { ...rule, lineHeight: 1 },
    'end'
  );
}

/** One standalone HTML document per slide, for one rotation variant. */
export function renderAdSlides(
  brief: CampaignBrief,
  pack: BrandPack,
  options: RenderAdOptions = {}
): string[] {
  assertValidBrief(brief, pack);
  const { width, height } = adSize(options.size ?? 'portrait');
  const index = options.variantIndex ?? 0;
  const variant =
    brief.rotation[
      ((index % brief.rotation.length) + brief.rotation.length) %
        brief.rotation.length
    ];
  if (!variant)
    throw new Error(`Brief "${brief.id}" has no rotation variants.`);
  return brief.slides.map(slide => {
    switch (slide.kind) {
      case 'record':
        return renderRecord(slide, variant, pack, width, height);
      case 'message':
        return renderMessage(slide, brief, pack, width, height);
      case 'end':
        return renderEnd(pack.endSlide, pack, width, height);
    }
  });
}

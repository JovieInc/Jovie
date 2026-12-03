/**
 * Horizontal block layout along one ancestor chain: where an element's
 * content box starts at the reviewer's viewport. Block flow, auto-margin
 * centering, max/min width, padding and flex/grid first children are
 * modelled; anything else (absolute positioning, a later flex sibling, a
 * width that depends on content) returns a reason instead of a number.
 */
import { computedStyle, prop } from './css-cascade.mjs';
import { evalLength } from './css-values.mjs';
import { ancestors, elementChildren } from './html.mjs';

const ZERO = /^(?:0|0px|0rem|0%)$/;

function len(value, base, cascade, fontPx = cascade.env.rootFontPx) {
  if (value === null || value === undefined) return 0;
  const v = String(value).trim();
  if (v === '' || ZERO.test(v)) return 0;
  return evalLength(v, {
    percentBase: base,
    vw: cascade.env.width,
    vh: cascade.env.height,
    rootFontPx: cascade.env.rootFontPx,
    fontPx,
  });
}

/** Used font size in px: own declaration against the parent's size. */
function fontSize(style, parentPx, cascade) {
  const own = style.props.get('font-size');
  if (!own || own.inherited) return parentPx;
  const px = len(own.value, parentPx, cascade, parentPx);
  return px === null || px === 0 ? parentPx : px;
}

function isAuto(value) {
  return String(value ?? '').trim() === 'auto';
}

function displayOf(style) {
  return String(prop(style, 'display') ?? 'block').trim();
}

/** The content box { x, width } of `el`, or { reason }. */
export function contentBox(cascade, el) {
  const chain = [...ancestors(el).reverse(), el].filter(
    node => node.tag !== 'html'
  );
  let box = { x: 0, width: cascade.env.width };
  let parentStyle = null;
  let parentEl = null;
  let fontPx = cascade.env.rootFontPx;
  for (const node of chain) {
    const style = computedStyle(cascade, node);
    fontPx = fontSize(style, fontPx, cascade);
    const L = (value, base) => len(value, base, cascade, fontPx);
    const display = displayOf(style);
    const position = String(prop(style, 'position') ?? 'static').trim();
    if (display === 'none')
      return { reason: `${describe(node)} is display:none` };
    if (position === 'absolute' || position === 'fixed')
      return { reason: `${describe(node)} is position:${position}` };
    if (display === 'contents') {
      continue;
    }
    const pDisplay = parentStyle ? displayOf(parentStyle) : 'block';
    const flexRow =
      /flex/.test(pDisplay) &&
      !/column/.test(String(prop(parentStyle, 'flex-direction') ?? 'row'));
    const grid = /grid/.test(pDisplay);
    const available = box.width;
    const ml = prop(style, 'margin-left');
    const mr = prop(style, 'margin-right');
    const widthRaw = prop(style, 'width');
    const maxRaw = prop(style, 'max-width');
    const minRaw = prop(style, 'min-width');
    let width = null;
    if (flexRow || grid) {
      const flow = elementChildren(parentEl).filter(sib => {
        const s = computedStyle(cascade, sib);
        return (
          displayOf(s) !== 'none' &&
          !/absolute|fixed/.test(String(prop(s, 'position') ?? ''))
        );
      });
      const columns = String(
        prop(parentStyle, 'grid-template-columns') ?? 'none'
      ).trim();
      const singleColumn =
        grid && /^(?:none|1fr|minmax\(0(?:px)?,\s*1fr\)|100%)$/.test(columns);
      const reversed = /reverse/.test(
        String(prop(parentStyle, 'flex-direction') ?? '')
      );
      if (!singleColumn && (flow[0] !== node || reversed))
        return {
          reason: `${describe(node)} is not the first item of a ${grid ? 'grid' : 'flex row'}`,
        };
      const justify = String(prop(parentStyle, 'justify-content') ?? 'normal');
      if (
        !singleColumn &&
        /center|end|right|space-around|space-evenly/.test(justify)
      )
        return {
          reason: `${describe(parentEl)} centers its items`,
          centered: true,
        };
      if (singleColumn) {
        const justifyItems = String(
          prop(parentStyle, 'justify-items') ?? 'normal'
        );
        if (/center/.test(justifyItems))
          return {
            reason: `${describe(parentEl)} centers its items`,
            centered: true,
          };
      }
      if (!widthRaw || isAuto(widthRaw)) {
        // Item width follows content; only its start edge is known.
        if (isAuto(ml) || isAuto(mr))
          return {
            reason: `${describe(node)} auto margins on a content-sized item`,
          };
        width = singleColumn ? available : null;
      } else if (
        (isAuto(ml) || isAuto(mr)) &&
        !singleColumn &&
        flow.length > 1
      ) {
        return {
          reason: `${describe(node)} auto margins share free space with siblings`,
        };
      }
    } else if (/flex/.test(pDisplay)) {
      const align = String(prop(parentStyle, 'align-items') ?? 'normal');
      const self = String(prop(style, 'align-self') ?? 'auto');
      if (/center/.test(self) || (self === 'auto' && /center/.test(align)))
        return {
          reason: `${describe(parentEl)} centers its items`,
          centered: true,
        };
    }
    if (width === null && widthRaw && !isAuto(widthRaw)) {
      if (/^(?:fit-content|max-content|min-content)/.test(widthRaw))
        return { reason: `${describe(node)} width is ${widthRaw}` };
      width = L(widthRaw, available);
      if (width === null)
        return {
          reason: `${describe(node)} width ${widthRaw} is not a definite length`,
        };
    }
    let mlPx = isAuto(ml) ? null : L(ml, available);
    // A heading's own negative start margin is optical alignment of its ink
    // to the column, not a different column.
    if (node === el && mlPx !== null && mlPx < 0) mlPx = 0;
    const mrPx = isAuto(mr) ? null : L(mr, available);
    if ((!isAuto(ml) && mlPx === null) || (!isAuto(mr) && mrPx === null))
      return { reason: `${describe(node)} margin is not a definite length` };
    if (width === null && !(flexRow || grid))
      width = available - (mlPx ?? 0) - (mrPx ?? 0);
    if (width !== null && maxRaw && maxRaw !== 'none') {
      const max = L(maxRaw, available);
      if (max === null) {
        // An indefinite cap (18ch) moves the start edge only when centering.
        if (isAuto(ml) || isAuto(mr))
          return {
            reason: `${describe(node)} max-width ${maxRaw} is not a definite length`,
          };
        width = Number.NaN;
      } else width = Math.min(width, max);
    }
    if (width !== null && minRaw && !isAuto(minRaw)) {
      const min = L(minRaw, available);
      if (min !== null) width = Math.max(width, min);
    }
    let left = mlPx ?? 0;
    if (width !== null) {
      if (isAuto(ml) && isAuto(mr)) left = (available - width) / 2;
      else if (isAuto(ml)) left = available - width - (mrPx ?? 0);
    }
    const pl = L(prop(style, 'padding-left'), available);
    const pr = L(prop(style, 'padding-right'), available);
    if (pl === null || pr === null)
      return { reason: `${describe(node)} padding is not a definite length` };
    const borderLeft = L(prop(style, 'border-left-width'), available) ?? 0;
    box = {
      x: box.x + left + pl + borderLeft,
      width: width === null ? null : width - pl - pr - borderLeft,
    };
    if (box.width === null && node !== el) {
      // Descendants need a definite width only to center or use percentages;
      // keep going with an unknown width and fail at the first such need.
      box.width = Number.NaN;
    }
    parentStyle = style;
    parentEl = node;
  }
  if (Number.isNaN(box.x)) return { reason: 'width depends on content' };
  const align = String(
    prop(computedStyle(cascade, el), 'text-align') ?? 'start'
  ).trim();
  if (/^(?:center|right|end|-webkit-center)$/.test(align))
    return {
      reason: `${describe(el)} text is ${align}-aligned`,
      centered: true,
      x: box.x,
    };
  return { x: Math.round(box.x * 100) / 100 };
}

export function describe(el) {
  if (!el) return '(root)';
  const id = el.attrs?.id ? `#${el.attrs.id}` : '';
  const cls = (el.classes ?? [])
    .slice(0, 3)
    .map(c => `.${c}`)
    .join('');
  return `${el.tag}${id}${cls}`;
}

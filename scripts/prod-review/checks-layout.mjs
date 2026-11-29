/**
 * Rendered-CSS checks: one content edge (the .public-container column) and
 * on-pack colors. Both evaluate production stylesheets at the reviewer's
 * viewport, not source.
 */

import { RULES } from './checks-chrome.mjs';
import { classify, colorTokens, parseColor, toHex } from './color.mjs';
import { buildCascade, computedStyle, prop } from './css-cascade.mjs';
import { matchesCompounds, parseSelectorList } from './css-select.mjs';
import { evalLength } from './css-values.mjs';
import { ancestors, findAll, findFirst, walk } from './html.mjs';
import { contentBox, describe } from './layout.mjs';

/** Edges within this many CSS px are the same edge (sub-pixel rounding). */
export const EDGE_TOLERANCE_PX = 2;

export function cascadeFor(ctx, page) {
  ctx.cascades ??= new Map();
  if (!ctx.cascades.has(page))
    ctx.cascades.set(page, buildCascade(page.sheets ?? [], ctx.env));
  return ctx.cascades.get(page);
}

/** The left edge of `.public-container` at this viewport, from production CSS. */
export function tokenEdge(cascade, page) {
  const probe = {
    type: 'element',
    tag: 'div',
    attrs: { class: 'public-container' },
    classes: ['public-container'],
    children: [],
    parent: page.doc.body,
  };
  const box = contentBox(cascade, probe);
  return box.x ?? null;
}

export function checkContainer(ctx) {
  const rule = RULES.container;
  const title =
    'Every marketing page starts its content on the homepage column';
  const findings = [];
  const ref = ctx.pages.find(p => p.path === ctx.config.reference && p.doc);
  if (!ref) {
    findings.push({
      rule,
      url: ctx.config.reference,
      message: 'homepage could not be read',
    });
    return { rule, title, findings, checked: 0 };
  }
  const expected = tokenEdge(cascadeFor(ctx, ref), ref);
  if (expected === null) {
    findings.push({
      rule,
      url: ref.url,
      message: '.public-container width does not resolve from production CSS',
    });
    return { rule, title, findings, checked: 0 };
  }
  let checked = 0;
  const measuredPages = [];
  for (const page of ctx.pages.filter(p => p.kind === 'marketing')) {
    if (!page.doc || page.status !== 200) {
      findings.push({
        rule,
        url: page.url,
        message: `page could not be read (${page.error ?? `HTTP ${page.status}`})`,
      });
      continue;
    }
    checked++;
    const cascade = cascadeFor(ctx, page);
    const main =
      findFirst(page.doc.body, el => el.tag === 'main') ?? page.doc.body;
    const headings = findAll(main, el => /^h[12]$/.test(el.tag)).slice(0, 12);
    const off = new Map();
    let measured = 0;
    for (const heading of headings) {
      const box = contentBox(cascade, heading);
      if (box.x === undefined || box.centered) continue;
      measured++;
      if (Math.abs(box.x - expected) > EDGE_TOLERANCE_PX) {
        const x = Math.round(box.x * 10) / 10;
        if (!off.has(x)) off.set(x, []);
        off.get(x).push(describe(heading));
      }
    }
    if (!measured) {
      findings.push({
        rule,
        url: page.url,
        message: `no left-aligned h1/h2 in <main> could be measured, so the edge is unproven`,
      });
      continue;
    }
    measuredPages.push(page.path);
    if (off.size)
      findings.push({
        rule,
        url: page.url,
        message: `content starts at ${[...off.keys()].map(x => `${x}px`).join(' and ')}, not the ${expected}px column (.public-container at ${ctx.env.width}px): ${[...off.values()].map(list => list[0]).join('; ')}`,
      });
  }
  return { rule, title, findings, checked, expected, measuredPages };
}

const COLOR_PROPS = [
  'color',
  'background-color',
  'background-image',
  'background',
  'box-shadow',
  'fill',
  'stroke',
];
const BORDER_SIDES = ['top', 'right', 'bottom', 'left'];

function hasTextMap(body) {
  const map = new WeakMap();
  const visit = el => {
    let text = false;
    for (const child of el.children ?? []) {
      if (child.type === 'text' && child.value.trim()) text = true;
      else if (child.type === 'element' && visit(child)) text = true;
    }
    map.set(el, text);
    return text;
  };
  visit(body);
  return map;
}

function matchesAny(el, selectors) {
  return selectors.some(sel => matchesCompounds(el, sel.compounds));
}

function within(el, selectors) {
  return (
    matchesAny(el, selectors) ||
    ancestors(el).some(a => a.tag !== '#document' && matchesAny(a, selectors))
  );
}

function borderColors(style, cascade) {
  const out = [];
  const px = value => {
    const first = String(value ?? '')
      .trim()
      .split(/\s+/)[0];
    if (!first) return null;
    if (/^(?:thin|medium|thick)$/.test(first)) return 1;
    return evalLength(first, {
      percentBase: 0,
      vw: cascade.env.width,
      vh: cascade.env.height,
      rootFontPx: 16,
    });
  };
  for (const side of BORDER_SIDES) {
    const shorthand = prop(style, `border-${side}`) ?? prop(style, 'border');
    const widthValue =
      prop(style, `border-${side}-width`) ??
      prop(style, 'border-width') ??
      shorthand;
    const styleValue =
      prop(style, `border-${side}-style`) ??
      prop(style, 'border-style') ??
      shorthand ??
      'none';
    if (
      !(px(widthValue) > 0) ||
      /^(?:none|hidden)\b/.test(String(styleValue).trim())
    )
      continue;
    const color =
      prop(style, `border-${side}-color`) ??
      prop(style, 'border-color') ??
      shorthand;
    if (color) out.push({ prop: `border-${side}-color`, value: color });
  }
  return out;
}

/** Off-pack colors in one declared value. */
function offPack(value, palette) {
  const out = [];
  for (const token of colorTokens(value)) {
    const rgba = parseColor(token);
    if (!rgba) continue;
    let verdict = classify(rgba, palette);
    if (verdict.kind === 'off-pack' && /^color-mix\(/i.test(token)) {
      // A pack accent tinted toward a neutral (or transparency) stays on pack.
      const inner = colorTokens(token.slice(token.indexOf('(') + 1, -1)).map(
        t => classify(parseColor(t), palette).kind
      );
      if (
        inner.includes('pack') &&
        inner.every(k => k === 'pack' || k === 'neutral' || k === 'invisible')
      )
        verdict = { kind: 'pack' };
    }
    if (verdict.kind === 'off-pack') out.push({ token, ...verdict });
  }
  return out;
}

export function checkColors(ctx) {
  const rule = RULES.colors;
  const title = 'Rendered colors are neutrals or the accent pack';
  const findings = [];
  const exempt = ctx.config.colors.exempt.flatMap(e =>
    parseSelectorList(e.selector)
  );
  const marksWithin = parseSelectorList(ctx.config.colors.marksAllowedWithin);
  let checked = 0;
  for (const page of ctx.pages.filter(
    p => p.kind === 'marketing' || p.kind === 'artist'
  )) {
    if (!page.doc || page.status !== 200) {
      findings.push({
        rule,
        url: page.url,
        message: `page could not be read (${page.error ?? `HTTP ${page.status}`})`,
      });
      continue;
    }
    checked++;
    const cascade = cascadeFor(ctx, page);
    const hasText = hasTextMap(page.doc.body);
    const seen = new Map();
    const record = (el, where, propName, value, palette) => {
      for (const hit of offPack(value, palette)) {
        const key = `${hit.hex}\u0000${where}`;
        if (seen.has(key)) continue;
        seen.set(key, {
          hex: hit.hex,
          nearest: hit.nearest,
          distance: hit.distance,
          where,
          prop: propName,
          element: describe(el),
        });
      }
    };
    for (const el of walk(page.doc.body)) {
      if (
        [
          'script',
          'style',
          'template',
          'noscript',
          'head',
          'title',
          'link',
          'meta',
        ].includes(el.tag)
      )
        continue;
      if ('hidden' in el.attrs || within(el, exempt)) continue;
      const palette = within(el, marksWithin)
        ? ctx.paletteWithMarks
        : ctx.palette;
      const style = computedStyle(cascade, el);
      for (const name of COLOR_PROPS) {
        const entry = style.props.get(name);
        if (!entry || entry.inherited) continue;
        if (name === 'color' && !hasText.get(el)) continue;
        record(el, entry.selector, name, entry.value, palette);
      }
      for (const b of borderColors(style, cascade)) {
        const entry =
          style.props.get(b.prop) ?? style.props.get('border-color');
        record(el, entry?.selector ?? 'border', b.prop, b.value, palette);
      }
      for (const attr of ['fill', 'stroke', 'stop-color', 'color']) {
        if (
          el.attrs[attr] &&
          [
            'svg',
            'path',
            'circle',
            'rect',
            'g',
            'stop',
            'line',
            'polygon',
            'ellipse',
            'use',
          ].includes(el.tag)
        )
          record(el, `<${el.tag} ${attr}>`, attr, el.attrs[attr], palette);
      }
      for (const pseudo of ['before', 'after']) {
        const ps = computedStyle(cascade, el, pseudo);
        const content = prop(ps, 'content');
        if (!content || /^(?:none|normal)$/.test(content.trim())) continue;
        for (const name of COLOR_PROPS) {
          const entry = ps.props.get(name);
          if (!entry || entry.inherited) continue;
          record(el, `${entry.selector}`, name, entry.value, palette);
        }
      }
    }
    if (seen.size) {
      const hits = [...seen.values()];
      findings.push({
        rule,
        url: page.url,
        message: `${hits.length} off-pack color use(s): ${hits
          .slice(0, 6)
          .map(
            h =>
              `${h.hex} ${h.prop} via ${h.where}${h.nearest ? ` (nearest ${h.nearest}, ΔE ${h.distance})` : ''}`
          )
          .join('; ')}${hits.length > 6 ? `; +${hits.length - 6} more` : ''}`,
        evidence: hits,
      });
    }
  }
  return { rule, title, findings, checked };
}

export { toHex };

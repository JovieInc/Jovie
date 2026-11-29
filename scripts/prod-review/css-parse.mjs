/**
 * Minimal CSS reader: style rules with their @media / @layer context, in
 * source order. Enough of the cascade to read production stylesheets the way
 * a 1440px dark-theme desktop browser applies them. Pure: text in, rules out.
 */

/** @typedef {{ width: number, height: number, colorScheme: string, rootFontPx: number }} ReviewEnv */

/**
 * The viewport every check evaluates (the audit's desktop width).
 * @type {Readonly<ReviewEnv>}
 */
export const DEFAULT_ENV = Object.freeze({
  width: 1440,
  height: 900,
  colorScheme: 'dark',
  rootFontPx: 16,
});

function stripComments(text) {
  return String(text).replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Index of the matching close brace for the open brace at `open`. */
function matchBrace(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return text.length;
}

/** Split on a separator at paren depth 0, outside quotes. */
export function splitTop(text, sep) {
  const out = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

export function parseDeclarations(body) {
  const out = [];
  for (const part of splitTop(body, ';')) {
    const colon = part.indexOf(':');
    if (colon < 1) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    if (!/^(?:--[\w-]+|-?[a-z][a-z-]*)$/.test(prop)) continue;
    let value = part.slice(colon + 1).trim();
    const important = /!\s*important\s*$/i.test(value);
    if (important) value = value.replace(/!\s*important\s*$/i, '').trim();
    out.push({
      prop: prop.startsWith('--') ? part.slice(0, colon).trim() : prop,
      value,
      important,
    });
  }
  return out;
}

/** Pseudo-layer for @property initial values: below every real layer. */
export const INITIAL_LAYER = '\u0000initial';

const SKIP_AT =
  /^@(?:keyframes|-webkit-keyframes|font-face|property|page|counter-style|font-feature-values|starting-style|container|view-transition|position-try)\b/i;

/**
 * Parse one stylesheet. `state` carries layer order across sheets so a page's
 * sheets share one cascade.
 */
export function parseCss(text, { sheet = 0, state = newCascadeState() } = {}) {
  const src = stripComments(text);
  const rules = [];
  const visit = (chunk, ctx) => {
    let i = 0;
    while (i < chunk.length) {
      const brace = chunk.indexOf('{', i);
      const semi = chunk.indexOf(';', i);
      if (brace === -1 && semi === -1) break;
      if (semi !== -1 && (brace === -1 || semi < brace)) {
        const statement = chunk.slice(i, semi).trim();
        const layers = /^@layer\s+([^{]+)$/i.exec(statement);
        if (layers)
          for (const name of layers[1].split(','))
            layerRank(state, joinLayer(ctx.layer, name.trim()));
        i = semi + 1;
        continue;
      }
      const prelude = chunk.slice(i, brace).trim();
      const close = matchBrace(chunk, brace);
      const body = chunk.slice(brace + 1, close);
      i = close + 1;
      if (prelude.startsWith('@')) {
        const registered = /^@property\s+(--[\w-]+)$/i.exec(prelude);
        if (registered) {
          // A registered property's initial value applies wherever it is unset.
          const initial = parseDeclarations(body).find(
            d => d.prop === 'initial-value'
          );
          if (initial)
            rules.push({
              selector: ':root',
              declarations: [
                { prop: registered[1], value: initial.value, important: false },
              ],
              media: [],
              layer: INITIAL_LAYER,
              order: state.order++,
              sheet,
            });
          continue;
        }
        if (SKIP_AT.test(prelude)) continue;
        const media = /^@media\s+(.+)$/is.exec(prelude);
        if (media) {
          visit(body, { ...ctx, media: [...ctx.media, media[1].trim()] });
          continue;
        }
        const layer = /^@layer\s*([^{]*)$/i.exec(prelude);
        if (layer) {
          const name = joinLayer(
            ctx.layer,
            layer[1].trim() || `anon${state.anon++}`
          );
          layerRank(state, name);
          visit(body, { ...ctx, layer: name });
          continue;
        }
        if (/^@supports\b/i.test(prelude)) {
          // Production targets evergreen browsers: assume support.
          if (!/\bnot\s*\(/i.test(prelude)) visit(body, ctx);
          continue;
        }
        if (/^@(?:scope|document)\b/i.test(prelude)) continue;
        continue;
      }
      // Style rule, possibly with nested rules.
      const selector = ctx.parent ? nestSelector(ctx.parent, prelude) : prelude;
      const own = [];
      const nested = [];
      let k = 0;
      let declStart = 0;
      while (k < body.length) {
        const b = body.indexOf('{', k);
        if (b === -1) break;
        const s = body.lastIndexOf(';', b);
        const nestedPrelude = body.slice(Math.max(s + 1, declStart), b);
        own.push(body.slice(declStart, Math.max(s + 1, declStart)));
        const c = matchBrace(body, b);
        nested.push(`${nestedPrelude}{${body.slice(b + 1, c)}}`);
        k = c + 1;
        declStart = k;
      }
      own.push(body.slice(declStart));
      const declarations = parseDeclarations(own.join(';'));
      if (declarations.length)
        rules.push({
          selector,
          declarations,
          media: ctx.media,
          layer: ctx.layer,
          order: state.order++,
          sheet,
        });
      for (const block of nested) visit(block, { ...ctx, parent: selector });
    }
  };
  visit(src, { media: [], layer: null, parent: null });
  return { rules, state };
}

function nestSelector(parent, child) {
  return splitTop(child, ',')
    .map(part => {
      const p = part.trim();
      return p.includes('&')
        ? splitTop(parent, ',')
            .map(par => p.replaceAll('&', `:is(${par.trim()})`))
            .join(',')
        : splitTop(parent, ',')
            .map(par => `${par.trim()} ${p}`)
            .join(',');
    })
    .join(',');
}

function joinLayer(parent, name) {
  return parent ? `${parent}.${name}` : name;
}

export function newCascadeState() {
  return { order: 0, layers: new Map(), anon: 0 };
}

function layerRank(state, name) {
  if (!state.layers.has(name)) state.layers.set(name, state.layers.size);
  return state.layers.get(name);
}

function lengthPx(value, env) {
  const m = /^(-?\d*\.?\d+)(px|rem|em)?$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === 'rem' || m[2] === 'em' ? n * env.rootFontPx : n;
}

function featureTrue(feature, env) {
  const f = feature
    .trim()
    .replace(/^\(|\)$/g, '')
    .trim();
  const colon = /^([a-z-]+)\s*:\s*(.+)$/i.exec(f);
  if (colon) {
    const [, name, raw] = colon;
    const value = raw.trim();
    const px = lengthPx(value, env);
    switch (name.toLowerCase()) {
      case 'min-width':
        return px !== null && env.width >= px;
      case 'max-width':
        return px !== null && env.width <= px;
      case 'min-height':
        return px !== null && env.height >= px;
      case 'max-height':
        return px !== null && env.height <= px;
      case 'prefers-color-scheme':
        return value === env.colorScheme;
      case 'prefers-reduced-motion':
        return value === 'no-preference';
      case 'hover':
      case 'any-hover':
        return value === 'hover';
      case 'pointer':
      case 'any-pointer':
        return value === 'fine';
      case 'orientation':
        return value === (env.width >= env.height ? 'landscape' : 'portrait');
      case 'prefers-contrast':
      case 'prefers-reduced-transparency':
      case 'prefers-reduced-data':
        return value === 'no-preference';
      case 'display-mode':
        return value === 'browser';
      case 'forced-colors':
      case 'inverted-colors':
        return value === 'none';
      case 'scripting':
        return value === 'enabled';
      default:
        return false;
    }
  }
  // Range syntax: (width >= 40rem), (40rem <= width < 64rem).
  const range = f.replace(/\s+/g, '');
  const parts = range.split(/(<=|>=|<|>)/);
  if (parts.length >= 3) {
    const axisValue = name =>
      name === 'width' ? env.width : name === 'height' ? env.height : null;
    for (let i = 0; i + 2 < parts.length; i += 2) {
      const left = parts[i];
      const op = parts[i + 1];
      const right = parts[i + 2];
      const a = axisValue(left) ?? lengthPx(left, env);
      const b = axisValue(right) ?? lengthPx(right, env);
      if (a === null || b === null) return false;
      const ok =
        op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
      if (!ok) return false;
    }
    return true;
  }
  if (/^(?:color|monochrome|grid)$/i.test(f))
    return f.toLowerCase() === 'color';
  return false;
}

function queryTrue(query, env) {
  let q = query.trim();
  let negate = false;
  if (/^not\s+/i.test(q)) {
    negate = true;
    q = q.replace(/^not\s+/i, '');
  }
  q = q.replace(/^only\s+/i, '');
  const parts = q.split(/\s+and\s+/i);
  let ok = true;
  for (const part of parts) {
    const p = part.trim();
    if (/^(?:all|screen)$/i.test(p)) continue;
    if (/^print$/i.test(p)) {
      ok = false;
      break;
    }
    if (/^not\s*\(/i.test(p)) {
      if (featureTrue(p.replace(/^not\s*/i, ''), env)) ok = false;
      continue;
    }
    if (!featureTrue(p, env)) {
      ok = false;
      break;
    }
  }
  return negate ? !ok : ok;
}

/** True when every nested @media list on the rule holds in `env`. */
export function mediaApplies(media, env = DEFAULT_ENV) {
  return media.every(list =>
    splitTop(list, ',').some(query => queryTrue(query, env))
  );
}

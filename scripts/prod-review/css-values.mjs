/**
 * CSS value helpers: var() substitution and length arithmetic (calc, min,
 * max, clamp) in CSS pixels. An expression this cannot evaluate returns null,
 * never a guess.
 */
import { splitTop } from './css-parse.mjs';

/** Substitute var(--x, fallback) from `vars` (a Map). Depth-limited. */
export function resolveVars(value, vars, depth = 0) {
  const text = String(value ?? '');
  if (depth > 24 || !text.includes('var(')) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf('var(', i);
    if (at === -1) {
      out += text.slice(i);
      break;
    }
    out += text.slice(i, at);
    let depthP = 0;
    let end = at + 3;
    for (; end < text.length; end++) {
      if (text[end] === '(') depthP++;
      else if (text[end] === ')') {
        depthP--;
        if (depthP === 0) break;
      }
    }
    const inner = text.slice(at + 4, end);
    const [name, ...rest] = splitTop(inner, ',');
    const fallback = rest.length ? rest.join(',').trim() : null;
    const own = vars.get(name.trim());
    let replacement;
    if (
      own !== undefined &&
      own !== null &&
      own.trim() !== '' &&
      own.trim() !== 'initial'
    )
      replacement = resolveVars(own, vars, depth + 1);
    else if (fallback !== null)
      replacement = resolveVars(fallback, vars, depth + 1);
    else replacement = '\u0000unresolved';
    out += replacement;
    i = end + 1;
  }
  return out;
}

export function isUnresolved(value) {
  return String(value).includes('\u0000unresolved');
}

/**
 * Evaluate a length to CSS px. `ctx` = { percentBase, vw, vh, rootFontPx,
 * fontPx }. Returns null when the value is not a definite length.
 */
export function evalLength(value, ctx) {
  const text = String(value ?? '').trim();
  if (!text || isUnresolved(text)) return null;
  try {
    const tokens = tokenize(text);
    const parser = { tokens, i: 0, ctx };
    const result = parseSum(parser);
    if (
      parser.i !== tokens.length ||
      result === null ||
      !Number.isFinite(result.n)
    )
      return null;
    if (result.unitless) return result.n === 0 ? 0 : null;
    return result.n;
  } catch {
    return null;
  }
}

function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(%|[a-z]+)?/i.exec(
      text.slice(i)
    );
    const prev = tokens[tokens.length - 1];
    const unaryOk =
      !prev || prev.t === 'op' || prev.t === '(' || prev.t === ',';
    if (num && (/\d|\./.test(c) || ((c === '-' || c === '+') && unaryOk))) {
      tokens.push({ t: 'num', v: num[0] });
      i += num[0].length;
      continue;
    }
    const fn = /^[a-z-]+\(/i.exec(text.slice(i));
    if (fn) {
      tokens.push({ t: 'fn', v: fn[0].slice(0, -1).toLowerCase() });
      i += fn[0].length;
      continue;
    }
    if ('+-*/'.includes(c)) {
      tokens.push({ t: 'op', v: c });
      i++;
      continue;
    }
    if (c === '(' || c === ')' || c === ',') {
      tokens.push({ t: c });
      i++;
      continue;
    }
    const word = /^[a-z-]+/i.exec(text.slice(i));
    if (word) {
      tokens.push({ t: 'word', v: word[0].toLowerCase() });
      i += word[0].length;
      continue;
    }
    throw new Error(`token ${c}`);
  }
  return tokens;
}

function unitToPx(raw, ctx) {
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|[a-z]+)?$/i.exec(raw);
  const n = Number(m[1]);
  const unit = (m[2] ?? '').toLowerCase();
  switch (unit) {
    case '':
      return { n, unitless: true };
    case 'px':
      return { n };
    case 'rem':
      return { n: n * ctx.rootFontPx };
    case 'em':
      return ctx.fontPx ? { n: n * ctx.fontPx } : null;
    case '%':
      return ctx.percentBase === null || ctx.percentBase === undefined
        ? null
        : { n: (n / 100) * ctx.percentBase };
    case 'vw':
    case 'svw':
    case 'lvw':
    case 'dvw':
      return { n: (n / 100) * ctx.vw };
    case 'vh':
    case 'svh':
    case 'lvh':
    case 'dvh':
      return { n: (n / 100) * ctx.vh };
    case 'vmin':
      return { n: (n / 100) * Math.min(ctx.vw, ctx.vh) };
    case 'vmax':
      return { n: (n / 100) * Math.max(ctx.vw, ctx.vh) };
    default:
      return null;
  }
}

function parseSum(p) {
  let left = parseProduct(p);
  while (left && p.tokens[p.i]?.t === 'op' && '+-'.includes(p.tokens[p.i].v)) {
    const op = p.tokens[p.i++].v;
    const right = parseProduct(p);
    if (!right) return null;
    if (
      Boolean(left.unitless) !== Boolean(right.unitless) &&
      !(left.n === 0 || right.n === 0)
    )
      return null;
    left = {
      n: op === '+' ? left.n + right.n : left.n - right.n,
      unitless: Boolean(left.unitless && right.unitless),
    };
  }
  return left;
}

function parseProduct(p) {
  let left = parseAtom(p);
  while (left && p.tokens[p.i]?.t === 'op' && '*/'.includes(p.tokens[p.i].v)) {
    const op = p.tokens[p.i++].v;
    const right = parseAtom(p);
    if (!right) return null;
    if (op === '*') {
      if (!left.unitless && !right.unitless) return null;
      left = {
        n: left.n * right.n,
        unitless: Boolean(left.unitless && right.unitless),
      };
    } else {
      if (!right.unitless || right.n === 0) return null;
      left = { n: left.n / right.n, unitless: left.unitless };
    }
  }
  return left;
}

function parseArgs(p) {
  const args = [];
  for (;;) {
    const v = parseSum(p);
    if (!v) return null;
    args.push(v);
    const t = p.tokens[p.i];
    if (t?.t === ',') {
      p.i++;
      continue;
    }
    if (t?.t === ')') {
      p.i++;
      return args;
    }
    return null;
  }
}

function parseAtom(p) {
  const t = p.tokens[p.i];
  if (!t) return null;
  if (t.t === 'num') {
    p.i++;
    return unitToPx(t.v, p.ctx);
  }
  if (t.t === '(') {
    p.i++;
    const v = parseSum(p);
    if (p.tokens[p.i]?.t !== ')') return null;
    p.i++;
    return v;
  }
  if (t.t === 'fn') {
    p.i++;
    const args = parseArgs(p);
    if (!args) return null;
    const mixed =
      args.some(a => a.unitless) && args.some(a => !a.unitless && a.n !== 0);
    if (mixed && t.v !== 'calc') return null;
    const unitless = args.every(a => a.unitless);
    switch (t.v) {
      case 'calc':
        return args.length === 1 ? args[0] : null;
      case 'min':
        return { n: Math.min(...args.map(a => a.n)), unitless };
      case 'max':
        return { n: Math.max(...args.map(a => a.n)), unitless };
      case 'clamp':
        return args.length === 3
          ? { n: Math.max(args[0].n, Math.min(args[1].n, args[2].n)), unitless }
          : null;
      default:
        return null;
    }
  }
  return null;
}

/** Expand margin/padding shorthands to physical left/right longhands. */
export function boxSides(prop, value) {
  const parts = splitTop(String(value).trim(), ' ').filter(Boolean);
  const kind = prop.startsWith('margin') ? 'margin' : 'padding';
  if (prop === kind) {
    const [top, right = top, , left = right] = parts;
    return { [`${kind}-left`]: left, [`${kind}-right`]: right };
  }
  if (prop === `${kind}-inline` || prop === `${kind}-x`) {
    const [start, end = start] = parts;
    return { [`${kind}-left`]: start, [`${kind}-right`]: end };
  }
  if (prop === `${kind}-inline-start` || prop === `${kind}-left`)
    return { [`${kind}-left`]: value };
  if (prop === `${kind}-inline-end` || prop === `${kind}-right`)
    return { [`${kind}-right`]: value };
  return null;
}

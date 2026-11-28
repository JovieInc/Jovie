/**
 * CSS selector parsing and matching against the html.mjs tree, at rest: no
 * hover, focus or active state. A selector this reader cannot evaluate never
 * matches, so an unknown never invents a style.
 */
import { splitTop } from './css-parse.mjs';
import { elementChildren } from './html.mjs';

/** Pseudo-elements that paint content of their own. */
export const PAINTING_PSEUDO = new Set(['before', 'after', 'marker']);
const REST_FALSE = new Set([
  'hover',
  'focus',
  'focus-visible',
  'focus-within',
  'active',
  'visited',
  'target',
  'target-within',
  'user-invalid',
  'user-valid',
  'invalid',
  'autofill',
  '-webkit-autofill',
  'fullscreen',
  'modal',
  'popover-open',
  'open',
  'playing',
  'paused',
  'host',
  'indeterminate',
  'read-only',
  'placeholder-shown',
]);
const REST_TRUE = new Set([
  'link',
  'any-link',
  'defined',
  'valid',
  'enabled',
  'read-write',
  'scope',
  'lang',
  'dir',
]);

function unescape(ident) {
  return ident.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|([^]))/g, (_, hex, ch) =>
    hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : ch
  );
}

const IDENT = /^-?(?:[_a-zA-Z -￿]|\\.)(?:[\w -￿-]|\\[0-9a-fA-F]{1,6}\s?|\\.)*/;

function readIdent(text, i) {
  const m = IDENT.exec(text.slice(i));
  return m ? { raw: m[0], value: unescape(m[0]), end: i + m[0].length } : null;
}

function readParens(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return text.length;
}

/** Parse one complex selector into compounds right-to-left friendly form. */
export function parseComplex(text) {
  const compounds = [];
  let combinator = null;
  let cur = null;
  const flush = () => {
    if (cur) {
      compounds.push({ ...cur, combinator });
      cur = null;
    }
  };
  const fresh = () => ({
    tag: null,
    ids: [],
    classes: [],
    attrs: [],
    pseudos: [],
    pseudoElement: null,
  });
  let i = 0;
  const s = text.trim();
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c) || c === '>' || c === '+' || c === '~') {
      let j = i;
      let comb = ' ';
      while (j < s.length && /[\s>+~]/.test(s[j])) {
        if (s[j] !== ' ' && !/\s/.test(s[j])) comb = s[j];
        j++;
      }
      if (cur) {
        flush();
        combinator = comb;
      }
      i = j;
      continue;
    }
    cur ??= fresh();
    if (c === '*') {
      i++;
    } else if (c === '.') {
      const id = readIdent(s, i + 1);
      if (!id) return null;
      cur.classes.push(id.value);
      i = id.end;
    } else if (c === '#') {
      const id = readIdent(s, i + 1);
      if (!id) return null;
      cur.ids.push(id.value);
      i = id.end;
    } else if (c === '[') {
      const end = s.indexOf(']', i);
      if (end === -1) return null;
      const m =
        /^\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*(i|s)?)?\s*$/.exec(
          s.slice(i + 1, end)
        );
      if (!m) return null;
      cur.attrs.push({
        name: m[1].toLowerCase(),
        op: m[2] ?? null,
        value: m[3] ?? m[4] ?? m[5] ?? '',
        ci: m[6] === 'i',
      });
      i = end + 1;
    } else if (c === ':') {
      const element = s[i + 1] === ':';
      const id = readIdent(s, i + (element ? 2 : 1));
      if (!id) return null;
      let arg = null;
      let end = id.end;
      if (s[end] === '(') {
        const close = readParens(s, end);
        arg = s.slice(end + 1, close);
        end = close + 1;
      }
      const name = id.value.toLowerCase();
      if (
        element ||
        ['before', 'after', 'first-line', 'first-letter'].includes(name)
      )
        cur.pseudoElement = name;
      else cur.pseudos.push({ name, arg });
      i = end;
    } else {
      const id = readIdent(s, i);
      if (!id) return null;
      cur.tag = id.value.toLowerCase();
      i = id.end;
    }
  }
  flush();
  if (!compounds.length) return null;
  return compounds;
}

/** Parse a selector list. Unparseable members are dropped. */
export function parseSelectorList(text) {
  return splitTop(text, ',')
    .map(part => ({ text: part.trim(), compounds: parseComplex(part) }))
    .filter(entry => entry.compounds);
}

export function specificity(compounds) {
  let a = 0;
  let b = 0;
  let c = 0;
  for (const cp of compounds) {
    a += cp.ids.length;
    b += cp.classes.length + cp.attrs.length;
    if (cp.tag) c++;
    if (cp.pseudoElement) c++;
    for (const p of cp.pseudos) {
      if (p.name === 'where') continue;
      if (['is', 'not', 'has'].includes(p.name) && p.arg) {
        const inner = parseSelectorList(p.arg).map(e =>
          specificity(e.compounds)
        );
        const best = inner.reduce(
          (m, s) => (cmpSpec(s, m) > 0 ? s : m),
          [0, 0, 0]
        );
        a += best[0];
        b += best[1];
        c += best[2];
      } else b++;
    }
  }
  return [a, b, c];
}

export function cmpSpec(x, y) {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

function attrMatches(el, { name, op, value, ci }) {
  if (!(name in el.attrs)) return false;
  if (!op) return true;
  let actual = el.attrs[name];
  let want = value;
  if (ci) {
    actual = actual.toLowerCase();
    want = want.toLowerCase();
  }
  switch (op) {
    case '=':
      return actual === want;
    case '~=':
      return actual.split(/\s+/).includes(want);
    case '|=':
      return actual === want || actual.startsWith(`${want}-`);
    case '^=':
      return want !== '' && actual.startsWith(want);
    case '$=':
      return want !== '' && actual.endsWith(want);
    case '*=':
      return want !== '' && actual.includes(want);
    default:
      return false;
  }
}

function nthMatches(arg, index) {
  const a = String(arg)
    .trim()
    .toLowerCase()
    .split(/\s+of\s+/)[0];
  if (a === 'odd') return index % 2 === 1;
  if (a === 'even') return index % 2 === 0;
  const m = /^([+-]?\d*)n\s*(?:([+-])\s*(\d+))?$/.exec(a.replace(/\s+/g, ''));
  if (!m) return Number(a) === index;
  const step =
    m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]);
  const offset = m[2] ? Number(`${m[2]}${m[3]}`) : 0;
  if (step === 0) return index === offset;
  const k = (index - offset) / step;
  return Number.isInteger(k) && k >= 0;
}

function pseudoMatches(el, { name, arg }) {
  if (REST_FALSE.has(name)) return false;
  if (REST_TRUE.has(name))
    return name === 'link' || name === 'any-link' ? 'href' in el.attrs : true;
  const siblings = el.parent ? elementChildren(el.parent) : [el];
  const index = siblings.indexOf(el) + 1;
  switch (name) {
    case 'root':
      return el.tag === 'html';
    case 'where':
    case 'is':
    case 'matches':
      return parseSelectorList(arg ?? '').some(e =>
        matchesCompounds(el, e.compounds)
      );
    case 'not':
      return !parseSelectorList(arg ?? '').some(e =>
        matchesCompounds(el, e.compounds)
      );
    case 'has':
      return hasMatches(el, arg ?? '');
    case 'first-child':
      return index === 1;
    case 'last-child':
      return index === siblings.length;
    case 'only-child':
      return siblings.length === 1;
    case 'nth-child':
      return nthMatches(arg, index);
    case 'nth-last-child':
      return nthMatches(arg, siblings.length - index + 1);
    case 'first-of-type':
      return siblings.filter(s => s.tag === el.tag).indexOf(el) === 0;
    case 'last-of-type': {
      const same = siblings.filter(s => s.tag === el.tag);
      return same.indexOf(el) === same.length - 1;
    }
    case 'nth-of-type':
      return nthMatches(
        arg,
        siblings.filter(s => s.tag === el.tag).indexOf(el) + 1
      );
    case 'empty':
      return !(el.children ?? []).some(
        c => c.type === 'element' || (c.type === 'text' && c.value.trim())
      );
    case 'checked':
      return 'checked' in el.attrs || 'selected' in el.attrs;
    case 'disabled':
      return 'disabled' in el.attrs;
    case 'required':
      return 'required' in el.attrs;
    case 'optional':
      return !('required' in el.attrs);
    default:
      return false;
  }
}

function hasMatches(el, arg) {
  for (const entry of parseSelectorList(arg)) {
    const relative = /^\s*([>+~])/.exec(entry.text)?.[1] ?? ' ';
    const siblings = el.parent ? elementChildren(el.parent) : [];
    const at = siblings.indexOf(el);
    let candidates;
    if (relative === '>') candidates = elementChildren(el);
    else if (relative === '+') candidates = siblings.slice(at + 1, at + 2);
    else if (relative === '~') candidates = siblings.slice(at + 1);
    else candidates = [...descendants(el)];
    if (candidates.some(c => matchesCompounds(c, entry.compounds, el)))
      return true;
  }
  return false;
}

function* descendants(el) {
  for (const child of elementChildren(el)) {
    yield child;
    yield* descendants(child);
  }
}

function compoundMatches(el, cp) {
  if (el.type !== 'element' || el.tag === '#document') return false;
  if (cp.tag && cp.tag !== el.tag) return false;
  for (const id of cp.ids) if (el.attrs.id !== id) return false;
  for (const cls of cp.classes) if (!el.classes.includes(cls)) return false;
  for (const attr of cp.attrs) if (!attrMatches(el, attr)) return false;
  for (const p of cp.pseudos) if (!pseudoMatches(el, p)) return false;
  return true;
}

/**
 * Match a compound list (left-to-right as parsed) against `el`, right to
 * left. `scope` stops ancestor walks for :has() relative selectors.
 */
export function matchesCompounds(el, compounds, scope = null) {
  const match = (node, index) => {
    if (!compoundMatches(node, compounds[index])) return false;
    if (index === 0) return true;
    const comb = compounds[index].combinator;
    if (comb === '>')
      return (
        node.parent && node.parent !== scope && match(node.parent, index - 1)
      );
    if (comb === ' ') {
      for (
        let p = node.parent;
        p && p !== scope && p.tag !== '#document';
        p = p.parent
      )
        if (match(p, index - 1)) return true;
      return false;
    }
    const siblings = node.parent ? elementChildren(node.parent) : [];
    const at = siblings.indexOf(node);
    if (comb === '+') return at > 0 && match(siblings[at - 1], index - 1);
    if (comb === '~') {
      for (let k = at - 1; k >= 0; k--)
        if (match(siblings[k], index - 1)) return true;
      return false;
    }
    return false;
  };
  return match(el, compounds.length - 1);
}

/** The key a rule is indexed by: its subject's first class, id or tag. */
export function subjectKey(compounds) {
  const subject = compounds[compounds.length - 1];
  if (subject.classes.length) return `.${subject.classes[0]}`;
  if (subject.ids.length) return `#${subject.ids[0]}`;
  if (subject.tag) return subject.tag;
  return '*';
}

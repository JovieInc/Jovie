/**
 * The cascade, at rest, at one viewport: which declaration wins for an
 * element, custom properties inherited down the tree, var() resolved.
 */
import {
  DEFAULT_ENV,
  INITIAL_LAYER,
  mediaApplies,
  newCascadeState,
  parseCss,
  parseDeclarations,
} from './css-parse.mjs';
import {
  cmpSpec,
  matchesCompounds,
  parseSelectorList,
  specificity,
  subjectKey,
} from './css-select.mjs';
import { boxSides, resolveVars } from './css-values.mjs';

/** Properties that inherit (the subset the checks read). */
const INHERITED = new Set([
  'color',
  'text-align',
  'visibility',
  'font-size',
  'direction',
]);

/**
 * Build one cascade from stylesheets in document order.
 * @param {string[]} sheets
 */
export function buildCascade(sheets, env = DEFAULT_ENV) {
  const state = newCascadeState();
  const entries = [];
  sheets.forEach((text, sheet) => {
    const { rules } = parseCss(text, { sheet, state });
    for (const rule of rules) {
      if (!mediaApplies(rule.media, env)) continue;
      for (const sel of parseSelectorList(rule.selector)) {
        entries.push({
          rule,
          selector: sel.text,
          compounds: sel.compounds,
          pseudoElement: sel.compounds[sel.compounds.length - 1].pseudoElement,
          spec: specificity(sel.compounds),
        });
      }
    }
  });
  const index = new Map();
  for (const entry of entries) {
    const key = subjectKey(entry.compounds);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(entry);
  }
  return {
    env,
    state,
    index,
    entries,
    memo: new WeakMap(),
    pseudoMemo: new WeakMap(),
  };
}

function layerWeight(cascade, layer) {
  if (layer === INITIAL_LAYER) return -1;
  // Unlayered styles beat every layer; later layers beat earlier ones.
  return layer === null
    ? Number.MAX_SAFE_INTEGER
    : (cascade.state.layers.get(layer) ?? 0);
}

function candidates(cascade, el) {
  const out = [];
  const add = key => {
    const list = cascade.index.get(key);
    if (list) out.push(...list);
  };
  add('*');
  add(el.tag);
  if (el.attrs.id) add(`#${el.attrs.id}`);
  for (const cls of new Set(el.classes)) add(`.${cls}`);
  return out;
}

/** Matching declarations for `el` (or its pseudo-element), lowest priority first. */
export function matchedDeclarations(cascade, el, pseudo = null) {
  const matched = [];
  for (const entry of candidates(cascade, el)) {
    if ((entry.pseudoElement ?? null) !== pseudo) continue;
    if (!matchesCompounds(el, entry.compounds)) continue;
    for (const decl of entry.rule.declarations)
      matched.push({ ...decl, entry, origin: 'author' });
  }
  if (!pseudo && el.attrs.style) {
    for (const decl of parseDeclarations(el.attrs.style))
      matched.push({ ...decl, entry: null, origin: 'inline' });
  }
  const weight = d => [
    d.important ? 1 : 0,
    d.origin === 'inline' ? 1 : 0,
    d.entry
      ? d.important
        ? -layerWeight(cascade, d.entry.rule.layer)
        : layerWeight(cascade, d.entry.rule.layer)
      : 0,
  ];
  matched.sort((x, y) => {
    const a = weight(x);
    const b = weight(y);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    if (x.entry && y.entry)
      return (
        cmpSpec(x.entry.spec, y.entry.spec) ||
        x.entry.rule.order - y.entry.rule.order
      );
    return 0;
  });
  return matched;
}

/**
 * Computed style: { vars: Map, props: Map<prop, {value, source}> } where
 * props hold the winning raw value (vars resolved) and the selector it came
 * from. Inherited props fall through from the parent.
 */
export function computedStyle(cascade, el, pseudo = null) {
  const memo = pseudo ? cascade.pseudoMemo : cascade.memo;
  const key = pseudo ? `${pseudo}` : 'self';
  const cached = memo.get(el)?.[key];
  if (cached) return cached;
  const parent = pseudo
    ? computedStyle(cascade, el)
    : el.parent && el.parent.tag !== '#document'
      ? computedStyle(cascade, el.parent)
      : null;
  const vars = new Map(parent ? parent.vars : []);
  const declared = matchedDeclarations(cascade, el, pseudo);
  for (const decl of declared)
    if (decl.prop.startsWith('--')) vars.set(decl.prop, decl.value);
  const props = new Map();
  if (parent)
    for (const [name, value] of parent.props)
      if (INHERITED.has(name)) props.set(name, { ...value, inherited: true });
  for (const decl of declared) {
    if (decl.prop.startsWith('--')) continue;
    const value = resolveVars(decl.value, vars);
    const keyword = value.trim().toLowerCase();
    const expanded = boxSides(decl.prop, value) ?? { [decl.prop]: value };
    for (const [name, v] of Object.entries(expanded)) {
      if (keyword === 'inherit') {
        const fromParent = parent?.props.get(name);
        if (fromParent) props.set(name, { ...fromParent, inherited: true });
        else props.delete(name);
        continue;
      }
      if (['initial', 'unset', 'revert', 'revert-layer'].includes(keyword)) {
        props.delete(name);
        continue;
      }
      props.set(name, {
        value: v,
        raw: decl.value,
        selector: decl.entry ? decl.entry.selector : 'style attribute',
        inherited: false,
      });
    }
  }
  const style = { vars, props };
  const slot = memo.get(el) ?? {};
  slot[key] = style;
  memo.set(el, slot);
  return style;
}

/** One resolved property value, or null. */
export function prop(style, name) {
  return style.props.get(name)?.value ?? null;
}

/**
 * Minimal, dependency-free HTML reader for the production page reviewer.
 * It builds an element tree from server-rendered HTML (no script runs), which
 * is what a crawler, a no-JS visitor and the first paint all see. Pure: text
 * in, tree out.
 */

const VOID = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(
    ' '
  )
);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
/** Elements whose content never paints. */
const NON_VISUAL = new Set(['script', 'style', 'template', 'noscript', 'head']);

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
};

export function decodeEntities(text) {
  return String(text).replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, body) => {
      if (body[0] === '#') {
        const code =
          body[1] === 'x' || body[1] === 'X'
            ? Number.parseInt(body.slice(2), 16)
            : Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[body.toLowerCase()] ?? whole;
    }
  );
}

function parseAttrs(source) {
  const attrs = {};
  const re =
    /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of source.matchAll(re)) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function element(tag, attrs, parent) {
  const node = {
    type: 'element',
    tag,
    attrs,
    classes: (attrs.class ?? '').split(/\s+/).filter(Boolean),
    children: [],
    parent,
  };
  if (parent) parent.children.push(node);
  return node;
}

/** Parse HTML into { root, html, body }. Tolerant of unclosed tags. */
export function parseHtml(source) {
  const root = element('#document', {}, null);
  let current = root;
  let i = 0;
  const n = source.length;
  const text = value => {
    if (value) current.children.push({ type: 'text', value, parent: current });
  };
  while (i < n) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      text(source.slice(i));
      break;
    }
    if (lt > i) text(source.slice(i, lt));
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      current.children.push({
        type: 'comment',
        value: source.slice(lt + 4, end === -1 ? n : end),
        parent: current,
      });
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (source[lt + 1] === '!' || source[lt + 1] === '?') {
      const end = source.indexOf('>', lt);
      i = end === -1 ? n : end + 1;
      continue;
    }
    const close = source[lt + 1] === '/';
    const nameMatch = /^[a-zA-Z][\w:-]*/.exec(
      source.slice(lt + (close ? 2 : 1), lt + 80)
    );
    if (!nameMatch) {
      text('<');
      i = lt + 1;
      continue;
    }
    const tag = nameMatch[0].toLowerCase();
    // Find the end of the tag, honouring quoted attribute values.
    let j = lt + (close ? 2 : 1) + nameMatch[0].length;
    let quote = null;
    while (j < n) {
      const c = source[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j++;
    }
    const inner = source.slice(lt + (close ? 2 : 1) + nameMatch[0].length, j);
    i = j + 1;
    if (close) {
      for (let node = current; node && node !== root; node = node.parent) {
        if (node.tag === tag) {
          current = node.parent;
          break;
        }
      }
      continue;
    }
    const node = element(tag, parseAttrs(inner), current);
    if (VOID.has(tag) || /\/\s*$/.test(inner)) continue;
    if (RAW_TEXT.has(tag)) {
      const end = source.toLowerCase().indexOf(`</${tag}`, i);
      const stop = end === -1 ? n : end;
      node.children.push({
        type: 'text',
        value: source.slice(i, stop),
        parent: node,
      });
      const gt = end === -1 ? n : source.indexOf('>', end);
      i = gt === -1 ? n : gt + 1;
      continue;
    }
    current = node;
  }
  applyStreamedSegments(root);
  const html = findFirst(root, el => el.tag === 'html') ?? root;
  const body = findFirst(root, el => el.tag === 'body') ?? html;
  return { root, html, body };
}

/**
 * React streams a Suspense boundary's content later in the document as
 * `<div hidden id="S:n">` and swaps it in with a two-line inline script
 * ($RC / $RS). Apply those swaps so the tree is what the first paint shows.
 */
export function applyStreamedSegments(root) {
  const segments = findAll(
    root,
    el =>
      el.tag === 'div' &&
      'hidden' in el.attrs &&
      /^[SP]:\d+$/.test(el.attrs.id ?? '')
  );
  for (const segment of segments) {
    const id = segment.attrs.id;
    const markerId = id.startsWith('S:') ? `B:${id.slice(2)}` : id;
    const marker = findFirst(
      root,
      el => el.tag === 'template' && el.attrs.id === markerId
    );
    if (!marker) continue;
    const siblings = marker.parent.children;
    const start = siblings.indexOf(marker);
    let end = start + 1;
    if (id.startsWith('S:')) {
      // Drop the fallback up to the boundary's closing <!--/$-->.
      let depth = 0;
      for (; end < siblings.length; end++) {
        const node = siblings[end];
        if (node.type !== 'comment') continue;
        if (/^\$[?!]?$/.test(node.value)) depth++;
        else if (node.value === '/$') {
          if (depth === 0) break;
          depth--;
        }
      }
    }
    const content = segment.children;
    for (const child of content) child.parent = marker.parent;
    siblings.splice(start, end - start, ...content);
    const owner = segment.parent.children;
    owner.splice(owner.indexOf(segment), 1);
  }
}

export function* walk(node) {
  for (const child of node.children ?? []) {
    if (child.type !== 'element') continue;
    yield child;
    yield* walk(child);
  }
}

export function findAll(node, predicate) {
  const out = [];
  for (const el of walk(node)) if (predicate(el)) out.push(el);
  return out;
}

export function findFirst(node, predicate) {
  for (const el of walk(node)) if (predicate(el)) return el;
  return null;
}

export function ancestors(el) {
  const out = [];
  for (
    let node = el.parent;
    node && node.tag !== '#document';
    node = node.parent
  )
    out.push(node);
  return out;
}

export function isInside(el, predicate) {
  return ancestors(el).some(predicate);
}

/** Text a reader sees: no script, style, template or hidden subtrees. */
export function visibleText(node) {
  const parts = [];
  const visit = current => {
    for (const child of current.children ?? []) {
      if (child.type === 'text') {
        parts.push(decodeEntities(child.value));
        continue;
      }
      if (child.type !== 'element' || NON_VISUAL.has(child.tag)) continue;
      if ('hidden' in child.attrs || child.attrs['aria-hidden'] === 'true')
        continue;
      if (/\bsr-only\b/.test(child.attrs.class ?? '')) continue;
      visit(child);
    }
  };
  visit(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Every <title> in document order (a second one is a streamed metadata leak). */
export function titles(doc) {
  return findAll(doc.root, el => el.tag === 'title').map(el =>
    decodeEntities(el.children.map(c => c.value ?? '').join('')).trim()
  );
}

/** Element children only. */
export function elementChildren(el) {
  return (el.children ?? []).filter(c => c.type === 'element');
}

/**
 * The React Server Components payload a Next.js page streams in
 * `self.__next_f.push([1,"..."])` scripts: the tree the client renders after
 * hydration. Used to name a page whose server HTML is empty.
 */
export function flightPayload(source) {
  let out = '';
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  for (const m of String(source).matchAll(re)) {
    try {
      out += JSON.parse(m[1]);
    } catch {
      // A malformed chunk is skipped; the rest still reads.
    }
  }
  return out;
}

/** Stylesheet hrefs in document order. */
export function stylesheetHrefs(doc) {
  return findAll(
    doc.root,
    el =>
      el.tag === 'link' &&
      /(?:^|\s)stylesheet(?:\s|$)/i.test(el.attrs.rel ?? '') &&
      Boolean(el.attrs.href)
  ).map(el => el.attrs.href);
}

/** Inline <style> blocks in document order. */
export function inlineStyles(doc) {
  return findAll(doc.root, el => el.tag === 'style').map(el =>
    el.children.map(c => c.value ?? '').join('')
  );
}

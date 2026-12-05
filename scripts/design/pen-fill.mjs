/**
 * Fill the see-through parts of a drafted Pen frame before it is saved, so its
 * picture can go to review. Used by scripts/design/pen-draft.mjs.
 */

/** Fill types Pen exports as a checkerboard ("gradient bgs dont render"). */
const UNEXPORTABLE_FILL_TYPES = new Set([
  'image',
  'mesh',
  'mesh-gradient',
  'noise',
  'shader',
  'pattern',
  'video',
]);

/** True when a fill paints: an opaque colour, a variable or a gradient. */
function paints(fill) {
  if (typeof fill === 'string') {
    if (fill.startsWith('$')) return true;
    const hex = fill.match(/^#([0-9a-f]{3,8})$/i)?.[1];
    if (!hex) return false;
    if (hex.length === 8) return hex.slice(6).toLowerCase() === 'ff';
    if (hex.length === 4) return hex[3].toLowerCase() === 'f';
    return true;
  }
  if (Array.isArray(fill)) return fill.some(paints);
  if (fill && typeof fill === 'object')
    return fill.enabled !== false && !UNEXPORTABLE_FILL_TYPES.has(fill.type);
  return false;
}

/**
 * Make a drafted frame export with no see-through parts, in place. A drafted
 * frame that leaves a section unfilled, or fills it with an image, mesh, noise
 * or shader, reaches review as a checkerboard and its picture is refused
 * (four chat drafts on Dec 5, each near its bottom left, where the sidebar's
 * "What's new" card sits; the canonical "Section / What's new" has no fill).
 * The frame itself, and each screen directly in it, gets the canvas fill when
 * it paints nothing; a fill Pen can't export becomes the canvas fill. Returns
 * a line per change, for the job log.
 * @param {{children?: any[], variables?: Record<string, unknown>}} doc
 * @param {string} frame
 */
export function fillSeeThrough(doc, frame) {
  const node = (doc?.children ?? [])
    .filter(n => n?.name === frame)
    .at(-1);
  if (!node) return [];
  const canvas = Object.hasOwn(doc.variables ?? {}, 'atom-surface-canvas')
    ? '$atom-surface-canvas'
    : '#030406';
  const changes = [];
  const fillIfBare = (n, where) => {
    if (paints(n.fill)) return;
    n.fill = canvas;
    changes.push(`${where} had no opaque fill: set to ${canvas}`);
  };
  fillIfBare(node, frame);
  for (const child of node.children ?? [])
    if (child?.type === 'frame')
      fillIfBare(child, `${frame} / ${child.name ?? child.id}`);
  const walk = (n, path) => {
    const fills = Array.isArray(n.fill) ? n.fill : [n.fill];
    const bad = fills.find(f => UNEXPORTABLE_FILL_TYPES.has(f?.type));
    if (bad) {
      changes.push(
        `${path} had ${bad.type} fill Pen can't export: set to ${canvas}`
      );
      n.fill = canvas;
    }
    for (const child of n.children ?? [])
      if (child && typeof child === 'object')
        walk(child, `${path} / ${child.name ?? child.id}`);
  };
  walk(node, frame);
  return changes;
}

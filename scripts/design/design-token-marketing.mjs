/**
 * Marketing token group for the Figma/DTCG export: --glow-* and --mk-* from
 * design-system.css, checked against the glow block in ziawi-color-sot.json.
 * The accent hexes (--marketing-accent-*, --glow-*-dot) are deferred: the
 * Noir Ion invariant keeps scene references out of design-system.css. Split out of
 * design-token-export.mjs (size cap); the color helpers are passed in.
 */
// ----------------------------------------------------------- marketing group

/** Marketing accent and glow color tokens -> the CSS var each reads. */
export function marketingColorSources(ziawi) {
  /** @type {Record<string, string>} */
  const map = {};
  for (const r of ziawi.marketingAccents.roles) {
    for (const part of ['edge', 'bloom', 'halo']) {
      map[`glow.${r}.${part}`] = `--glow-${r}-${part}`;
    }
  }
  return map;
}

const REM_PX = 16;

/**
 * Classify a resolved `--mk-*` / `--glow-*` value.
 * @returns {{type: 'dimension'|'number'|'color', value: string|number}|null}
 */
export function classifyMarketingValue(raw, colorToHex) {
  const v = String(raw).trim();
  const px = v.match(/^(-?[\d.]+)px$/);
  if (px) return { type: 'dimension', value: `${Number.parseFloat(px[1])}px` };
  const rem = v.match(/^(-?[\d.]+)rem$/);
  if (rem) {
    return {
      type: 'dimension',
      value: `${Number.parseFloat(rem[1]) * REM_PX}px`,
    };
  }
  if (/^-?[\d.]+$/.test(v)) return { type: 'number', value: Number(v) };
  const ratio = v.match(/^([\d.]+)\s*\/\s*([\d.]+)$/);
  if (ratio) {
    return {
      type: 'number',
      value: Number((Number(ratio[1]) / Number(ratio[2])).toFixed(4)),
    };
  }
  if (/^(#|rgba?\()/i.test(v)) return { type: 'color', value: colorToHex(v) };
  return null; // gradients and other composites stay CSS-only
}

/**
 * The marketing token group as flat `a.b.c` -> { type, value }, same in both modes.
 * @param {any} ziawi
 */
export function buildMarketingWith(ziawi, vars, { resolveVar, colorToHex }) {
  /** @type {Record<string, {type: string, value: string|number}>} */
  const out = {};
  for (const [name, cssVar] of Object.entries(marketingColorSources(ziawi))) {
    if (vars[cssVar] === undefined) throw new Error(`${cssVar} missing`);
    out[name] = {
      type: 'color',
      value: colorToHex(resolveVar(vars[cssVar], vars)),
    };
  }
  for (const [cssVar, raw] of Object.entries(vars)) {
    const isMk = cssVar.startsWith('--mk-');
    const isGlowCap = /^--glow-(bloom|halo|edge|dot)-/.test(cssVar);
    if (!isMk && !isGlowCap) continue;
    const hit = classifyMarketingValue(resolveVar(raw, vars), colorToHex);
    if (!hit) continue;
    const name = isMk
      ? `mk.${cssVar.slice('--mk-'.length)}`
      : `glow.${cssVar.slice('--glow-'.length)}`;
    out[name] = hit;
  }
  return out;
}

/** CSS marketing colors and glow caps must match ZiaWI. */
export function marketingMismatches(ziawi, marketing) {
  /** @type {string[]} */
  const problems = [];
  const caps = {
    'glow.bloom-alpha-max': ziawi.glow.bloomAlphaMax,
    'glow.bloom-alpha-default': ziawi.glow.bloomAlphaDefault,
    'glow.halo-alpha': ziawi.glow.haloAlpha,
    'glow.edge-alpha': ziawi.glow.edgeAlpha,
    'glow.edge-width': ziawi.glow.edgeWidth,
    'glow.dot-size': ziawi.glow.dotSize,
  };
  for (const [name, want] of Object.entries(caps)) {
    const got = marketing[name]?.value;
    if (got !== want) problems.push(`${name}: css ${got}, ZiaWI ${want}`);
  }
  if (ziawi.glow.bloomAlphaMax > 0.25) {
    problems.push(
      `glow.bloomAlphaMax ${ziawi.glow.bloomAlphaMax} exceeds the 0.25 cap`
    );
  }
  return problems;
}

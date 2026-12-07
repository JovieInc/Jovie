export const MODES = /** @type {const} */ (['light', 'dark']);

const lower = value => String(value).toLowerCase();

/**
 * Compare the code export with the committed Figma snapshot.
 * @param {any} snapshot parsed figma-variables.snapshot.json
 * @param {ReturnType<typeof import('./design-token-export.mjs').flatExport>} flat
 * @param {{modes: string[], variables: string[]}} baseline existing sync gaps
 * @returns {{status: 'in-sync'|'drift', findings: string[], warnings: string[]}}
 */
export function compareSnapshot(
  snapshot,
  flat,
  baseline = { modes: [], variables: [] }
) {
  const vars = snapshot?.variables ?? {};
  if (!snapshot?.figmaFileKeyEnv || Object.keys(vars).length === 0) {
    return {
      status: 'drift',
      findings: ['Figma snapshot is missing or empty'],
      warnings: [],
    };
  }
  /** @type {string[]} */
  const findings = [];
  /** @type {string[]} */
  const warnings = [];
  const modes = MODES.filter(mode => (snapshot.modes ?? MODES).includes(mode));
  const missingModes = MODES.filter(mode => !modes.includes(mode));
  const missingVariables = Object.keys(flat).filter(
    name => !Object.hasOwn(vars, name)
  );
  for (const [kind, missing, allowed] of [
    ['mode', missingModes, baseline.modes],
    ['variable', missingVariables, baseline.variables],
  ]) {
    for (const name of missing) {
      if (!allowed.includes(name))
        findings.push(`new missing Figma ${kind}: ${name}`);
    }
    for (const name of allowed) {
      if (!missing.includes(name)) {
        findings.push(
          `remove resolved ${kind} from figma-sync-baseline.json: ${name}`
        );
      }
    }
  }
  for (const mode of missingModes)
    warnings.push(`mode not in Figma yet: ${mode}`);
  if (missingVariables.length) {
    warnings.push(
      `${missingVariables.length} code variables not in Figma yet: ${missingVariables.join(', ')}`
    );
  }
  for (const [name, got] of Object.entries(vars)) {
    if (!Object.hasOwn(flat, name)) {
      findings.push(`in Figma, not in code export: ${name}`);
      continue;
    }
    for (const mode of modes) {
      const a = lower(got.values?.[mode]);
      const b = lower(flat[name].values[mode]);
      if (a !== b) findings.push(`${name} (${mode}): Figma ${a}, code ${b}`);
    }
  }
  return { status: findings.length ? 'drift' : 'in-sync', findings, warnings };
}

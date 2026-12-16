#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"docs/pen-stills/pen-variable-baseline.json","semantic":"unreviewed"}
/**
 * Check Pen variables against design.tokens.json.
 *
 * The live .pen file is not in the repo. CI compares the committed export at
 * docs/pen-stills/pen-variables.json. Dark is the only mode that is compared.
 * The committed coverage floor advances with the live export.
 *
 *   node scripts/invariants/pen-token-parity.mjs
 *   node scripts/invariants/pen-token-parity.mjs \
 *     --pen "/path/to/file.pen" \
 *     --write-export docs/pen-stills/pen-variables.json
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colorToHex } from '../design/design-token-export.mjs';

export const EXPORT_SCHEMA = 'pen-variables-export/v1';
export const ALIAS_SCHEMA = 'pen-token-aliases/v1';
export const BASELINE_SCHEMA = 'pen-token-parity-baseline/v1';
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** @param {string} input */
export function parseColor(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  const hex = text.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let body = hex[1];
    if (body.length === 3 || body.length === 4) {
      body = [...body].map(char => char + char).join('');
    }
    if (body.length !== 6 && body.length !== 8) return null;
    const r = Number.parseInt(body.slice(0, 2), 16);
    const g = Number.parseInt(body.slice(2, 4), 16);
    const b = Number.parseInt(body.slice(4, 6), 16);
    const a =
      body.length === 8 ? Number.parseInt(body.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a: Math.round(a * 100) / 100 };
  }
  const rgb = text.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i
  );
  if (!rgb) return null;
  return {
    r: Math.round(Number(rgb[1])),
    g: Math.round(Number(rgb[2])),
    b: Math.round(Number(rgb[3])),
    a: Math.round((rgb[4] === undefined ? 1 : Number(rgb[4])) * 100) / 100,
  };
}

/** @param {unknown} left @param {unknown} right */
export function colorsEqual(left, right) {
  const a = parseColor(String(left));
  const b = parseColor(String(right));
  return Boolean(
    a && b && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a
  );
}

/**
 * Last theme entry whose axes are satisfied wins. A bare value applies to
 * every mode. Evaluation passes { mode: 'dark' } explicitly.
 * @param {unknown} value
 * @param {Record<string, string>} theme
 */
export function resolveThemedValue(value, theme) {
  if (!Array.isArray(value)) return value;
  let winner;
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const axes = entry.theme ?? {};
    const satisfied = Object.entries(axes).every(
      ([axis, axisValue]) => theme[axis] === axisValue
    );
    if (satisfied) winner = entry.value;
  }
  return winner;
}

/** @param {any} doc */
export function variableEntries(doc) {
  if (doc?.schema === EXPORT_SCHEMA && Array.isArray(doc.variables)) {
    return doc.variables.map(variable => ({
      name: variable.name,
      type: variable.type,
      modes: {
        dark: variable.modes?.dark ?? null,
        light: variable.modes?.light ?? null,
      },
    }));
  }
  const source = doc?.variables;
  if (!source || typeof source !== 'object') {
    throw new Error('Pen document has no variables object');
  }
  const rows = Array.isArray(source)
    ? source
    : Object.entries(source).map(([name, value]) => ({
        name,
        ...(value ?? {}),
      }));
  return rows.map(variable => ({
    name: variable.name,
    type: variable.type,
    modes: {
      dark: resolveThemedValue(variable.value, { mode: 'dark' }) ?? null,
      light: resolveThemedValue(variable.value, { mode: 'light' }) ?? null,
    },
  }));
}

/** @param {any} doc */
export function toExportDocument(doc, source = {}) {
  return {
    schema: EXPORT_SCHEMA,
    coverage: 'full',
    primaryMode: 'dark',
    source,
    variables: variableEntries(doc).map(variable => ({
      name: variable.name,
      ...(variable.type ? { type: variable.type } : {}),
      modes: variable.modes,
    })),
  };
}

const GROUPS = {
  color: 'atom',
  space: 'space',
  fontSize: 'text',
  radius: 'radius',
  logoSize: 'logo',
};

/** @param {any} tokens @param {Record<string, string>} aliases */
export function desiredVariables(tokens, aliases) {
  const names = new Map(
    Object.entries(aliases).map(([name, token]) => [token, name])
  );
  const variables = Object.entries(GROUPS).flatMap(([group, prefix]) =>
    Object.entries(tokens[group] ?? {}).map(([key, node]) => {
      const token = `${group}.${key}`;
      const name = names.get(token) ?? `${prefix}-${key.replaceAll('.', '-')}`;
      const value = node.$value;
      if (group === 'color') {
        return { name, type: 'color', modes: { dark: colorToHex(value) } };
      }
      if (!/^-?\d+(?:\.\d+)?px$/.test(value)) {
        throw new Error(`Invalid pixel dimension for ${token}`);
      }
      return {
        name,
        type: 'number',
        modes: { dark: Number.parseFloat(value) },
      };
    })
  );
  const desiredNames = new Set(variables.map(variable => variable.name));
  if (desiredNames.size !== variables.length || variables.length === 0) {
    throw new Error(
      'Desired Pen variables must have unique names and be nonempty'
    );
  }
  if (Object.keys(aliases).some(name => !desiredNames.has(name))) {
    throw new Error('A Pen alias has no unique design token');
  }
  return variables.sort((a, b) =>
    a.name < b.name ? -1 : Number(a.name > b.name)
  );
}

/** @param {ReturnType<typeof desiredVariables>} variables */
export function serializeDesired(variables) {
  const entries = variables.map(({ name, type, modes }) => [
    name,
    { type, value: modes.dark },
  ]);
  const doc = {
    schema: 'pen-variables-desired/v1',
    primaryMode: 'dark',
    variables: Object.fromEntries(entries),
  };
  return JSON.stringify(doc, null, 2) + '\n';
}

/**
 * @param {any} doc
 * @param {ReturnType<typeof desiredVariables>} desired
 * @param {{exported: number, desired: number}} minimum
 */
export function comparePenTokens(doc, desired, minimum) {
  /** @type {Array<{id: string, detail: string}>} */
  const findings = [];
  if (doc?.primaryMode && doc.primaryMode !== 'dark') {
    findings.push({
      id: 'primary-mode',
      detail: 'Pen variable export primaryMode must be dark',
    });
  }
  const targets = new Map(desired.map(variable => [variable.name, variable]));
  const seen = new Set();
  let exported = 0;
  for (const { name, type, modes } of variableEntries(doc)) {
    if (seen.has(name)) {
      findings.push({
        id: `duplicate:${name}`,
        detail: 'Pen variable appears more than once',
      });
      continue;
    }
    seen.add(name);
    const target = targets.get(name);
    if (!target) {
      findings.push({
        id: `unmapped:${name}`,
        detail: 'Pen variable has no design token',
      });
      continue;
    }
    exported += 1;
    const expected = target.modes.dark;
    const actual = modes.dark;
    const equal =
      target.type === 'color'
        ? colorsEqual(actual, expected)
        : actual === expected;
    if ((type && type !== target.type) || !equal) {
      findings.push({
        id: `value:${name}:dark`,
        detail: `Expected ${target.type} ${expected}, got ${type ?? 'value'} ${actual}`,
      });
    }
  }
  const coverage = { exported, desired: desired.length };
  const comparison =
    exported * minimum.desired - minimum.exported * desired.length;
  if (comparison < 0) {
    findings.push({
      id: 'coverage',
      detail: `Coverage fell below ${minimum.exported}/${minimum.desired}`,
    });
  }
  return { findings, coverage, grew: comparison > 0 };
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--'))
      args[token.slice(2)] = true;
    else {
      args[token.slice(2)] = next;
      i += 1;
    }
  }
  return args;
}

function loadPen(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read Pen file ${path}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `${path} is not a JSON Pen document. Export variables from the .pen file on the design machine; do not commit the .pen.`
    );
  }
}

function loadDesired(root) {
  const aliasDoc = readJson(
    join(root, 'docs/pen-stills/pen-variable-aliases.json')
  );
  if (aliasDoc.schema !== ALIAS_SCHEMA) {
    throw new Error(`aliases schema must be ${ALIAS_SCHEMA}`);
  }
  return desiredVariables(
    readJson(join(root, 'design.tokens.json')),
    aliasDoc.aliases
  );
}

export function checkPaths(root = REPO_ROOT) {
  const doc = readJson(join(root, 'docs/pen-stills/pen-variables.json'));
  const baseline = readJson(
    join(root, 'docs/pen-stills/pen-variable-baseline.json')
  );
  const minimum = baseline.minimumCoverage;
  if (
    baseline.schema !== BASELINE_SCHEMA ||
    !Number.isSafeInteger(minimum?.exported) ||
    !Number.isSafeInteger(minimum?.desired) ||
    minimum.desired <= 0 ||
    minimum.exported < 0 ||
    minimum.exported > minimum.desired
  ) {
    throw new Error('Invalid Pen coverage baseline');
  }
  const desired = loadDesired(root);
  const result = comparePenTokens(doc, desired, minimum);
  const path = join(root, 'docs/pen-stills/pen-variables.desired.json');
  if (
    !existsSync(path) ||
    readFileSync(path, 'utf8') !== serializeDesired(desired)
  ) {
    result.findings.push({
      id: 'stale-desired',
      detail: 'Run pen-token-parity.mjs --write-desired',
    });
  }
  return result;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      'usage: pen-token-parity.mjs [--pen file.pen --write-export out.json] [--check | --write-desired | --write-baseline out.json]\n'
    );
    return;
  }
  if (args.pen && args['write-export']) {
    const doc = loadPen(String(args.pen));
    const out = toExportDocument(doc, {
      name: String(args.pen),
      inRepo: false,
      sha256: null,
    });
    writeFileSync(
      resolve(String(args['write-export'])),
      `${JSON.stringify(out, null, 2)}\n`
    );
    process.stdout.write(
      `wrote ${args['write-export']} (${out.variables.length} variables)\n`
    );
    return;
  }
  if (args['write-desired']) {
    writeFileSync(
      join(REPO_ROOT, 'docs/pen-stills/pen-variables.desired.json'),
      serializeDesired(loadDesired(REPO_ROOT))
    );
    return;
  }
  const { coverage, findings, grew } = checkPaths(REPO_ROOT);
  const percent = ((coverage.exported / coverage.desired) * 100).toFixed(2);
  process.stdout.write(
    `Pen coverage: ${coverage.exported}/${coverage.desired} (${percent}%)\n`
  );
  if (findings.length) {
    for (const finding of findings)
      process.stderr.write(`${finding.id}: ${finding.detail}\n`);
    process.exitCode = 1;
  } else if (args['write-baseline']) {
    const baseline = { schema: BASELINE_SCHEMA, minimumCoverage: coverage };
    writeFileSync(
      resolve(String(args['write-baseline'])),
      `${JSON.stringify(baseline, null, 2)}\n`
    );
  } else if (grew) {
    process.stderr.write(
      'Increase the committed floor with --write-baseline docs/pen-stills/pen-variable-baseline.json\n'
    );
    process.exitCode = 1;
  }
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) main();

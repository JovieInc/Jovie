/**
 * One design rulebook, compiled from every public rule source (JOV-17298).
 *
 * canon/design-rulebook.jsonl is a projection, never an authority: edit the rule
 * in its source, then run `pnpm design:rulebook:write`. It gives every rule one
 * id, scope, check tier and precedence, and says which checks enforce it.
 *
 * The Pen lint is pasted into pen.dev and cannot read files, so --write also
 * renders its thresholds and rule citations into the marked block in
 * pen-marketing-lint.js. One rule per line keeps parallel PRs mergeable.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const OUTPUT = 'canon/design-rulebook.jsonl';
export const LINT = 'scripts/design/pen-marketing-lint.js';
const CONFIG = 'scripts/anti-slop/rulebook.config.json';
const TASTE = 'docs/design-system/TASTE.md';
const INVARIANTS = 'canon/invariants.jsonl';
const DESIGN = 'DESIGN.md';
const ANTI_SLOP = 'docs/design-system/anti-slop-rules.json';
const BIBLE = 'docs/marketing/ART_DIRECTION_BIBLE.md';
const INTERFACE = 'docs/design-system/interface-rules.md';
const DIRECTIONS = 'canon/design-refs/directions';
const CANDIDATES = 'canon/design-rule-candidates.jsonl';
const PAINTED = 'apps/web/tests/e2e/utils/route-dom-painted-rules.ts';
export const TIERS = ['deterministic', 'vision-fast', 'taste', 'human'];
const START = '// rulebook:start';
const END = '// rulebook:end';

/** @typedef {{id: string, source: string, statement: string, scope: string[], tier: string, status: string, precedence: number, checks: string[]}} Rule */
/** @typedef {(file: string) => string} Read */

/** @type {Read} */
export const readRepo = file => readFileSync(join(ROOT, file), 'utf8');
const pad = n => String(n).padStart(2, '0');
const clean = text =>
  text
    .replace(/\[([^\]]+)\](?:\([^)]*\))?/gu, '$1')
    .replace(/\*\*|`/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();

/** Top-level list items, with wrapped lines joined. Nested bullets stay with their parent. */
function listItems(text) {
  const items = [];
  let open = false;
  for (const line of text.split('\n')) {
    const start = line.match(/^(\d+\.|-) +(.*)$/u);
    if (start) {
      items.push(start[2]);
      open = true;
    } else if (open && /^\s+\S/u.test(line)) {
      items[items.length - 1] += ` ${line.trim().replace(/^- /u, '')}`;
    } else if (line.trim()) open = false;
  }
  return items.map(clean);
}

function sections(markdown) {
  return markdown
    .split(/^(?=#{1,4} )/mu)
    .map(block => {
      const [head, ...body] = block.split('\n');
      return {
        title: head.replace(/^#+ */u, '').trim(),
        body: body.join('\n'),
      };
    })
    .filter(section => listItems(section.body).length);
}

function tableRows(markdown) {
  return markdown
    .split('\n')
    .filter(line => /^\| *[a-z]+-/u.test(line))
    .map(line =>
      line
        .split('|')
        .slice(1, -1)
        .map(cell => cell.trim())
    );
}

const jsonl = text =>
  text
    .split('\n')
    .filter(line => line.trim())
    .map(line => JSON.parse(line));

/** @param {Read} read */
function collect(read, config, directionFiles) {
  const rows = [];
  const add = (kind, source, id, statement, extra = {}) =>
    rows.push({
      id,
      source,
      statement: clean(statement),
      scope: extra.scope ?? ['marketing', 'app'],
      tier: config.tiers[id] ?? extra.tier ?? 'taste',
      status: extra.status ?? 'active',
      precedence: config.precedence[kind],
      checks: extra.checks ?? [],
    });

  listItems(read(TASTE)).forEach((text, i) =>
    add('taste-sheet', TASTE, `TASTE-${pad(i + 1)}`, text)
  );

  for (const row of jsonl(read(INVARIANTS))) {
    const value = row.policy?.value ?? {};
    const list =
      row.id === 'JOV-INV-019'
        ? value.invariants
        : row.id === 'JOV-INV-038'
          ? value.rules
          : [];
    for (const rule of list)
      add(
        'invariant',
        `${INVARIANTS}#${row.id}`,
        `${row.id.replace('JOV-', '')}/${rule.id}`,
        rule.statement,
        {
          tier: {
            deterministic: 'deterministic',
            'visual-semantic': 'vision-fast',
          }[rule.classification],
          checks: rule.detectors ?? [],
        }
      );
  }

  for (const { title, body } of sections(read(DESIGN))) {
    const role = config.designMdSections[title];
    if (!role)
      throw new Error(
        `${DESIGN} section "${title}" has list items but no role. Mark it "rules" or "not-rules" in ${CONFIG}.`
      );
    if (role !== 'rules') continue;
    const slug = title
      .replace(/\(.*\)/u, '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z]+/gu, '-');
    listItems(body).forEach((text, i) =>
      add('design-md', DESIGN, `DESIGN/${slug}-${i + 1}`, text)
    );
  }

  for (const rule of JSON.parse(read(ANTI_SLOP)).rules) {
    const { kind, status, check } = rule.enforcement;
    const tier =
      kind === 'static'
        ? 'deterministic'
        : kind === 'human+vision'
          ? 'taste'
          : kind === 'human'
            ? 'human'
            : 'vision-fast';
    add('anti-slop', ANTI_SLOP, rule.id, rule.statement, {
      scope: rule.scope,
      tier,
      checks: status === 'enforced' ? [check] : [],
    });
  }

  const publicRules = read(BIBLE).split(/^## Public rules$/mu)[1] ?? '';
  listItems(publicRules).forEach((text, i) =>
    add('art-direction', BIBLE, `ADB-${pad(i + 1)}`, text, {
      scope: ['marketing', 'media'],
    })
  );

  for (const [id, status, owner, rule] of tableRows(read(INTERFACE))) {
    const linted = /`lint:/u.test(owner);
    add('interface', INTERFACE, `UI/${id}`, rule, {
      scope: ['app', 'marketing'],
      status: status === 'skipped' ? 'skipped' : 'active',
      tier: linted ? 'deterministic' : 'taste',
      checks: linted ? [clean(owner)] : [],
    });
  }

  for (const file of directionFiles) {
    const doc = JSON.parse(read(`${DIRECTIONS}/${file}`));
    const groups = { ...doc.principles, avoid: doc.antiGoals ?? [] };
    for (const [group, list] of Object.entries(groups))
      list.forEach((text, i) =>
        add(
          'direction',
          `${DIRECTIONS}/${file}`,
          `DIR/${doc.id}/${group}-${i + 1}`,
          group === 'avoid' ? `Avoid: ${text}` : text,
          { scope: doc.surfaces, status: 'reference' }
        )
      );
  }

  for (const rule of jsonl(read(CANDIDATES)))
    add('candidate', CANDIDATES, rule.id, rule.statement, {
      scope: [rule.hierarchyLevel],
      status: 'candidate',
      tier: {
        deterministic: 'deterministic',
        'visual-semantic': 'vision-fast',
      }[rule.enforcementMode],
    });
  return rows;
}

/**
 * @param {{read?: Read, directionFiles?: string[]}} [input]
 * @returns {{rules: Rule[], penChecks: Record<string, {rules: string[], params: object}>}}
 */
export function compile({
  read = readRepo,
  directionFiles = readdirSync(join(ROOT, DIRECTIONS))
    .filter(file => file.endsWith('.json'))
    .sort(),
} = {}) {
  const config = JSON.parse(read(CONFIG));
  const rules = collect(read, config, directionFiles);
  const byId = new Map();
  for (const rule of rules) {
    if (byId.has(rule.id)) throw new Error(`duplicate rule id ${rule.id}`);
    if (!rule.statement) throw new Error(`${rule.id} has no statement`);
    if (!TIERS.includes(rule.tier))
      throw new Error(`${rule.id} has unknown tier ${rule.tier}`);
    byId.set(rule.id, rule);
  }
  for (const id of Object.keys(config.tiers))
    if (!byId.has(id))
      throw new Error(`${CONFIG} sets a tier for missing ${id}`);
  for (const [name, check] of Object.entries(config.penChecks))
    for (const id of check.rules) {
      const rule = byId.get(id);
      if (!rule) throw new Error(`Pen check ${name} cites missing rule ${id}`);
      if (rule.status !== 'active')
        throw new Error(`Pen check ${name} cites ${rule.status} rule ${id}`);
      rule.checks.push(`pen-lint:${name}`);
    }
  attachPainted(byId, config.paintedRules, read(PAINTED));
  assertChecked(rules, config.uncheckedRules);
  return { rules, penChecks: config.penChecks };
}

/** Every painted kind proves at least one rule, and no mapping outlives its kind. */
function attachPainted(byId, painted, source) {
  const list = /PAINTED_RULE_KINDS = \[([^\]]*)\]/u.exec(source)?.[1] ?? '';
  const kinds = [...list.matchAll(/'([\w-]+)'/gu)].map(match => match[1]);
  const mapped = Object.keys(painted);
  const odd = [
    ...kinds.filter(kind => !painted[kind]?.length),
    ...mapped.filter(kind => !kinds.includes(kind)),
  ];
  if (!kinds.length || odd.length)
    throw new Error(
      `${CONFIG} paintedRules and ${PAINTED} disagree on: ${odd.join(', ')}`
    );
  for (const [kind, ids] of Object.entries(painted))
    for (const id of ids) {
      const rule = byId.get(id);
      if (rule?.status !== 'active')
        throw new Error(
          `Painted rule ${kind} cites ${id}, which is not active`
        );
      rule.checks.push(`painted:${kind}`);
    }
}

/**
 * A rule a script can decide needs a check on the day it is written. Rules that
 * had none on 2026-12-27 are listed; the list only shrinks (JOV-18371).
 */
function assertChecked(rules, listed) {
  const bare = rules
    .filter(rule => rule.status === 'active' && rule.tier === 'deterministic')
    .filter(rule => !rule.checks.length)
    .map(rule => rule.id);
  const fresh = bare.filter(id => !listed.includes(id));
  const stale = listed.filter(id => !bare.includes(id));
  if (fresh.length)
    throw new Error(
      `${fresh.join(', ')}: a deterministic rule needs a check that catches a planted break`
    );
  if (stale.length)
    throw new Error(
      `${CONFIG} uncheckedRules only shrinks; remove ${stale.join(', ')}`
    );
}

export function render({ rules, penChecks }) {
  const header = {
    schema: 'jovie.design-rulebook/v1',
    generatedBy: 'scripts/anti-slop/rulebook.mjs',
    note: 'Generated projection. Edit the rule in its source, then run pnpm design:rulebook:write. Higher precedence wins; reference rules guide composition only and candidate rules are not enforced.',
  };
  const checks = Object.entries(penChecks).map(([penCheck, check]) => ({
    penCheck,
    ...check,
  }));
  return `${[header, ...checks, ...rules].map(row => JSON.stringify(row)).join('\n')}\n`;
}

/** Replace the generated block in the paste-in Pen lint. */
export function renderLint(source, penChecks) {
  const from = source.indexOf(START);
  const to = source.indexOf(END);
  if (from < 0 || to < from) throw new Error(`${LINT} has no rulebook block`);
  const rows = Object.entries(penChecks).map(
    ([name, { rules, params }]) =>
      `  "${name}": ${JSON.stringify({ cite: rules.join(', '), ...params })}`
  );
  // A template literal keeps one check per line without a formatter override.
  const block = `${START} (generated from ${OUTPUT}; run pnpm design:rulebook:write)
const RULES = JSON.parse(\`{
${rows.join(',\n')}
}\`);
`;
  return source.slice(0, from) + block + source.slice(to);
}

export function main(argv, { read = readRepo, write = writeFileSync } = {}) {
  const book = compile({ read });
  const wanted = {
    [OUTPUT]: render(book),
    [LINT]: renderLint(read(LINT), book.penChecks),
  };
  if (argv.includes('--write')) {
    for (const [file, text] of Object.entries(wanted))
      write(join(ROOT, file), text);
  } else {
    const stale = Object.keys(wanted).filter(file => {
      try {
        return read(file) !== wanted[file];
      } catch {
        return true;
      }
    });
    if (stale.length) {
      process.stderr.write(
        `design rulebook is stale: ${stale.join(', ')}. A rule source changed. Run: node scripts/anti-slop/rulebook.mjs --write\n`
      );
      return 1;
    }
  }
  const active = book.rules.filter(rule => rule.status === 'active');
  const checked = active.filter(rule => rule.checks.length).length;
  process.stdout.write(
    `design rulebook: ${book.rules.length} rules, ${active.length} active, ${checked} with an automatic check\n`
  );
  return 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));

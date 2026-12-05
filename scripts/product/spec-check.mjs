#!/usr/bin/env node
/**
 * Product spec contract (docs/product/specs/README.md).
 *
 * Checks every spec in docs/product/specs against the bar for its status and
 * validates the loop scorecard. `--report` prints loop health instead of only
 * pass/fail: specs by status, review rounds, prediction hit rate and retros
 * that are due. The report never fails the run; the contract does.
 *
 * Usage: node scripts/product/spec-check.mjs [--dir <path>] [--report] [--today YYYY-MM-DD]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SECTION_HEADINGS = Object.freeze([
  'Problem and evidence',
  'Who and the job',
  'Requirements and acceptance examples',
  'Options considered',
  'Competitive benchmark',
  'Design',
  'Architecture',
  'Done contract',
  'Prediction and kill rule',
  'Review log',
]);

export const STATUSES = Object.freeze([
  'draft',
  'in-review',
  'ready',
  'building',
  'shipped',
  'killed',
]);

const FILLED_STATUSES = new Set(['in-review', 'ready', 'building', 'shipped']);
const GATED_STATUSES = new Set(['ready', 'building', 'shipped']);
const SCORED_LENSES = Object.freeze([
  'product',
  'design',
  'benchmark',
  'architecture',
]);
const OUTCOMES = new Set(['pending', 'hit', 'miss', 'inconclusive']);
const SCORECARD_EVENTS = new Set(['review', 'gate', 'retro', 'eval']);

/** Minimum score per lens before a spec may be handed to engineering. Ratchets up only. */
export const REVIEW_BAR = 7;

const SKIPPED_FILES = new Set(['README.md', '_TEMPLATE.md']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;

function scalar(raw) {
  const value = raw.trim().replace(/^(['"])(.*)\1$/u, '$2');
  if (/^-?\d+(?:\.\d+)?$/u.test(value)) return Number(value);
  return value;
}

/**
 * Parses the frontmatter subset specs use: `key: value` lines, and one level
 * of two-space-indented children under a key with no value.
 */
export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/u);
  if (lines[0] !== '---') {
    throw new Error('missing frontmatter: the file must start with ---');
  }
  const end = lines.indexOf('---', 1);
  if (end === -1) throw new Error('frontmatter is not closed with ---');
  const data = {};
  let parent = null;
  for (const [offset, line] of lines.slice(1, end).entries()) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const child = /^ {2}([a-z_]+):\s*(.*)$/u.exec(line);
    const top = /^([a-z_]+):\s*(.*)$/u.exec(line);
    if (child && parent) {
      data[parent][child[1]] = scalar(child[2]);
    } else if (top) {
      if (top[2].trim() === '') {
        parent = top[1];
        data[parent] = {};
      } else {
        parent = null;
        data[top[1]] = scalar(top[2]);
      }
    } else {
      throw new Error(`frontmatter line ${offset + 2} is not "key: value"`);
    }
  }
  return { data, body: lines.slice(end + 1).join('\n') };
}

/** Splits the body into its `## N. Heading` sections, in file order. */
export function splitSections(body) {
  const sections = [];
  let current = null;
  for (const line of body.split(/\r?\n/u)) {
    const heading = /^## (\d+)\. (.+?)\s*$/u.exec(line);
    if (heading) {
      current = { number: Number(heading[1]), title: heading[2], lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections.map(s => ({ ...s, text: s.lines.join('\n').trim() }));
}

function stripCode(text) {
  return text.replace(/```[\s\S]*?```/gu, '').replace(/`[^`\n]*`/gu, '');
}

export function findPlaceholder(text) {
  const prose = stripCode(text).replace(/<https?:\/\/[^>\s]+>/gu, '');
  const match = /\bTODO\b|\bTBD\b|<[^>\n]{1,80}>/u.exec(prose);
  return match ? match[0] : null;
}

function isPlaceholder(value) {
  return (
    value === undefined ||
    value === null ||
    value === '' ||
    (typeof value === 'string' && findPlaceholder(value) !== null)
  );
}

function countTopLevelItems(text) {
  return text.split(/\r?\n/u).filter(line => /^(?:[-*]|\d+\.)\s+\S/u.test(line))
    .length;
}

function linkedTableRows(text) {
  return text
    .split(/\r?\n/u)
    .filter(line => line.trim().startsWith('|'))
    .slice(2)
    .filter(line => /https?:\/\/\S/u.test(line)).length;
}

/**
 * @param {string} text spec file contents
 * @param {{ slug?: string, template?: { sections: Array<{title: string, text: string}> } }} [context]
 * @returns {string[]} contract violations; empty means the spec meets its bar
 */
export function checkSpec(text, { slug, template } = {}) {
  const errors = [];
  let parsed;
  try {
    parsed = parseFrontmatter(text);
  } catch (error) {
    return [error.message];
  }
  const { data, body } = parsed;
  const status = data.status;

  if (!STATUSES.includes(status)) {
    errors.push(`status must be one of ${STATUSES.join(', ')} (got ${status})`);
    return errors;
  }
  if (slug && data.spec !== slug) {
    errors.push(`spec: must equal the file name (${slug}), got ${data.spec}`);
  }
  if (!Number.isInteger(data.loop_version) || data.loop_version < 1) {
    errors.push('loop_version must be a positive integer');
  }

  const reviews = data.reviews ?? {};
  for (const lens of SCORED_LENSES) {
    const score = reviews[lens];
    if (typeof score !== 'number' || score < 0 || score > 10) {
      errors.push(`reviews.${lens} must be a number from 0 to 10`);
    }
  }
  if (!['pending', 'pass', 'fail'].includes(reviews.adversarial)) {
    errors.push('reviews.adversarial must be pending, pass or fail');
  }
  if (!OUTCOMES.has(data.outcome)) {
    errors.push(`outcome must be one of ${[...OUTCOMES].join(', ')}`);
  } else if (
    data.outcome !== 'pending' &&
    !['shipped', 'killed'].includes(status)
  ) {
    errors.push(
      'outcome may leave pending only once the spec is shipped or killed'
    );
  }

  if (!FILLED_STATUSES.has(status) && status !== 'killed') return errors;
  if (status === 'killed') return errors;

  const sections = splitSections(body);
  const titles = sections.map(s => s.title);
  SECTION_HEADINGS.forEach((title, index) => {
    if (titles[index] !== title) {
      errors.push(
        `section ${index + 1} must be "## ${index + 1}. ${title}" (got ${titles[index] ? `"${titles[index]}"` : 'nothing'})`
      );
    }
  });
  if (errors.some(e => e.startsWith('section '))) return errors;

  sections.forEach((section, index) => {
    const label = `section ${index + 1} (${section.title})`;
    if (!section.text) {
      errors.push(`${label} is empty`);
      return;
    }
    if (template?.sections?.[index]?.text === section.text) {
      errors.push(`${label} is still the template text`);
      return;
    }
    const placeholder = findPlaceholder(section.text);
    if (placeholder) errors.push(`${label} has a placeholder: ${placeholder}`);
  });

  const byTitle = Object.fromEntries(sections.map(s => [s.title, s.text]));
  if (!/^\s*[-*]\s*direct:\s*\S/mu.test(byTitle['Problem and evidence'])) {
    errors.push('section 1 needs at least one "- direct:" evidence line');
  }
  if (countTopLevelItems(byTitle['Options considered']) < 2) {
    errors.push('section 4 needs at least two options');
  }
  if (linkedTableRows(byTitle['Competitive benchmark']) < 2) {
    errors.push('section 5 needs at least two competitor rows with links');
  }
  if (!/`[^`\n]+`/u.test(byTitle['Done contract'])) {
    errors.push('section 8 needs at least one runnable check in backticks');
  }

  if (!GATED_STATUSES.has(status)) return errors;

  if (!/^JOV-\d+$/u.test(String(data.linear ?? ''))) {
    errors.push(
      'linear must name the issue (JOV-<n>) before engineering takes it'
    );
  }
  for (const lens of SCORED_LENSES) {
    if (typeof reviews[lens] === 'number' && reviews[lens] < REVIEW_BAR) {
      errors.push(
        `reviews.${lens} is ${reviews[lens]}; the bar is ${REVIEW_BAR}`
      );
    }
  }
  if (reviews.adversarial !== 'pass') {
    errors.push('reviews.adversarial must be pass');
  }
  const prediction = data.prediction ?? {};
  for (const key of ['metric', 'baseline', 'target']) {
    if (isPlaceholder(prediction[key])) {
      errors.push(`prediction.${key} must be filled in`);
    }
  }
  if (!DATE_RE.test(String(prediction.measure_by ?? ''))) {
    errors.push('prediction.measure_by must be a YYYY-MM-DD date');
  }
  return errors;
}

/** @returns {{ rows: object[], errors: string[] }} */
export function parseScorecard(text) {
  const rows = [];
  const errors = [];
  text.split(/\r?\n/u).forEach((line, index) => {
    if (!line.trim()) return;
    const where = `scorecard line ${index + 1}`;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      errors.push(`${where} is not JSON`);
      return;
    }
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      errors.push(`${where} must be an object`);
      return;
    }
    if (typeof row.spec !== 'string' || !row.spec) {
      errors.push(`${where} needs spec`);
    }
    if (!SCORECARD_EVENTS.has(row.event)) {
      errors.push(
        `${where} event must be one of ${[...SCORECARD_EVENTS].join(', ')}`
      );
    }
    if (!Number.isInteger(row.loop_version) || row.loop_version < 1) {
      errors.push(`${where} needs a positive integer loop_version`);
    }
    if (!DATE_RE.test(String(row.at ?? '').slice(0, 10))) {
      errors.push(`${where} needs at as an ISO date`);
    }
    if (
      row.rounds !== undefined &&
      (!Number.isInteger(row.rounds) || row.rounds < 0)
    ) {
      errors.push(`${where} rounds must be a non-negative integer`);
    }
    if (row.outcome !== undefined && !OUTCOMES.has(row.outcome)) {
      errors.push(
        `${where} outcome must be one of ${[...OUTCOMES].join(', ')}`
      );
    }
    rows.push(row);
  });
  return { rows, errors };
}

/**
 * Loop health for the self-improvement pass. Never fails the run.
 * @param {Array<{ slug: string, data: object }>} specs
 * @param {object[]} rows scorecard rows
 * @param {string} today YYYY-MM-DD
 */
export function buildReport(specs, rows, today) {
  const byStatus = Object.fromEntries(STATUSES.map(s => [s, 0]));
  for (const spec of specs) {
    if (spec.data.status in byStatus) byStatus[spec.data.status] += 1;
  }
  const gateRounds = rows
    .filter(r => r.event === 'gate' && Number.isInteger(r.rounds))
    .map(r => r.rounds);
  const hits = specs.filter(s => s.data.outcome === 'hit').length;
  const misses = specs.filter(s => s.data.outcome === 'miss').length;
  const retrosDue = specs
    .filter(
      s =>
        s.data.status === 'shipped' &&
        s.data.outcome === 'pending' &&
        DATE_RE.test(String(s.data.prediction?.measure_by ?? '')) &&
        s.data.prediction.measure_by <= today
    )
    .map(s => s.slug);
  return {
    byStatus,
    meanGateRounds: gateRounds.length
      ? gateRounds.reduce((a, b) => a + b, 0) / gateRounds.length
      : null,
    predictionHitRate: hits + misses ? hits / (hits + misses) : null,
    retrosDue,
  };
}

export function runSpecCheck({ dir, today }) {
  const errors = [];
  const specs = [];
  const templatePath = join(dir, '_TEMPLATE.md');
  let template;
  if (existsSync(templatePath)) {
    const templateText = readFileSync(templatePath, 'utf8');
    const templateErrors = checkSpec(templateText, {});
    for (const e of templateErrors) errors.push(`_TEMPLATE.md: ${e}`);
    try {
      template = {
        sections: splitSections(parseFrontmatter(templateText).body),
      };
    } catch {
      template = undefined;
    }
  } else {
    errors.push('_TEMPLATE.md is missing');
  }

  const files = readdirSync(dir)
    .filter(f => f.endsWith('.md') && !SKIPPED_FILES.has(f))
    .sort();
  for (const file of files) {
    const slug = basename(file, '.md');
    const text = readFileSync(join(dir, file), 'utf8');
    for (const e of checkSpec(text, { slug, template })) {
      errors.push(`${file}: ${e}`);
    }
    try {
      specs.push({ slug, data: parseFrontmatter(text).data });
    } catch {
      // already reported above
    }
  }

  const scorecardPath = join(dir, 'scorecard.jsonl');
  const { rows, errors: scorecardErrors } = existsSync(scorecardPath)
    ? parseScorecard(readFileSync(scorecardPath, 'utf8'))
    : { rows: [], errors: ['scorecard.jsonl is missing'] };
  errors.push(...scorecardErrors);

  return {
    errors,
    report: buildReport(specs, rows, today),
    specCount: files.length,
  };
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const dir = resolve(argValue('--dir') ?? join(root, 'docs/product/specs'));
  const today = argValue('--today') ?? new Date().toISOString().slice(0, 10);
  const { errors, report, specCount } = runSpecCheck({ dir, today });
  if (process.argv.includes('--report')) {
    console.log(JSON.stringify(report, null, 2));
  }
  if (errors.length) {
    console.error(`spec-check: ${errors.length} problem(s)\n`);
    for (const e of errors) console.error(`- ${e}`);
    console.error(
      '\nfix: see docs/product/specs/README.md for the bar each status must meet'
    );
    process.exit(1);
  }
  console.log(`spec-check: ${specCount} spec(s) meet their bar`);
}

/**
 * Taste-label capture: Tim's verdict ledger. Every time Tim keeps, kills or
 * asks for a fix on a frame or page (chat, approvals artifact, Pen, design
 * review) the reviewer stores it: the image, the verdict, his exact words, the
 * frame, the date, and the anti-slop rule ids it maps to. Judges calibrate
 * from it (vision-calibration.mjs), and the retrieval critic
 * (scripts/vision/taste-critic.mjs) shows the nearest calls to Opus for every
 * image it reviews.
 *
 * Two ledgers, one schema. The public repo keeps only the code and the old
 * product-UI seed rows (docs/design-system/taste-labels/labels.jsonl). Tim's
 * verdicts on imagery and the frames they judge stay private: set
 * JOVIE_TASTE_LEDGER to a jsonl outside the repo (images sit beside it, paths
 * relative to its folder). `add` and `attach` write there; nothing in that
 * ledger is ever committed.
 *
 * Verdicts: approve (keep), reject (kill), fix (keep going, with his change).
 * split: library rows feed retrieval; heldout rows are the frozen agreement
 * test set (HELDOUT_TARGET). New rows are assigned by a hash of their id until
 * the held-out set is full, then every new row joins the library. Never move a
 * row between splits by hand.
 *
 *   node scripts/invariants/art-direction/taste-labels.mjs add --id <slug> --surface <text> \
 *     --verdict approve|reject|fix --words "<Tim's words>" --rules ASR-023,ASR-026 \
 *     [--image <file>] [--source <ref>] [--ref <message id>] [--frame <Pen frame>] \
 *     [--asset <asset key>] [--date YYYY-MM-DD] [--by tim|agent] \
 *     [--judge cliche=defect --judge polish=ok]
 *   node scripts/invariants/art-direction/taste-labels.mjs attach --id <slug> --image <file>
 *   node scripts/invariants/art-direction/taste-labels.mjs list
 *   node scripts/invariants/art-direction/taste-labels.mjs validate   # public + private
 */
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, extname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from './paths.mjs';
import { CRITERIA } from './vision-calibration.mjs';

export const TASTE_DIR = 'docs/design-system/taste-labels';
export const TASTE_LABELS = `${TASTE_DIR}/labels.jsonl`;
const REGISTRY = 'docs/design-system/anti-slop-rules.json';
const ID = /^[a-z0-9][a-z0-9-]{2,60}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
export const VERDICTS = Object.freeze(['approve', 'reject', 'fix']);
export const SPLITS = Object.freeze(['library', 'heldout']);
export const HELDOUT_TARGET = 50;
/** Rows tagged `by: agent` are agent opinions: never ground truth, never retrieved. */
export const AUTHORS = Object.freeze(['tim', 'agent']);

/** Stable 0–99 bucket from the row id, so the split never depends on order. */
export const splitBucket = id =>
  Number.parseInt(
    createHash('sha256').update(String(id)).digest('hex').slice(0, 8),
    16
  ) % 100;

/**
 * Held-out assignment for a new row: about half of Tim's rows go to the test
 * set until it holds HELDOUT_TARGET, then the set is frozen and everything
 * joins the library.
 */
export function assignSplit(row, rows = []) {
  if ((row.by ?? 'tim') !== 'tim') return 'library';
  const held = rows.filter(r => r.split === 'heldout').length;
  if (held >= HELDOUT_TARGET) return 'library';
  return splitBucket(row.id) < 50 ? 'heldout' : 'library';
}

/** Env var naming Tim's private verdict ledger (a jsonl outside the repo). */
export const PRIVATE_LEDGER_ENV = 'JOVIE_TASTE_LEDGER';
export const privateLedger = (env = process.env) =>
  env[PRIVATE_LEDGER_ENV] || null;

const LEDGER_DIR = Symbol('ledgerDir');

function readJsonl(file, ledgerDir) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const row = JSON.parse(line);
      if (ledgerDir)
        Object.defineProperty(row, LEDGER_DIR, { value: ledgerDir });
      return row;
    });
}

/**
 * The public seed rows only (what CI validates and the judges calibrate on).
 * The seed file is frozen, so its split is derived from each id's bucket
 * rather than stored, and the file itself never changes.
 */
export function readTasteLabels(root = REPO_ROOT) {
  const rows = readJsonl(join(root, TASTE_LABELS));
  rows.forEach((row, i) => {
    row.split ??= assignSplit(row, rows.slice(0, i));
  });
  return rows;
}

/** Rows from Tim's private ledger, or none when it isn't configured here. */
export function readPrivateLabels(ledger = privateLedger()) {
  return ledger ? readJsonl(ledger, dirname(ledger)) : [];
}

/** Public seed rows plus the private ledger: what retrieval and the eval use. */
export function readAllTasteLabels(root = REPO_ROOT, ledger = privateLedger()) {
  return [...readTasteLabels(root), ...readPrivateLabels(ledger)];
}

/** Absolute path of a row's image: private rows resolve beside their ledger. */
export function resolveImage(row, root = REPO_ROOT) {
  if (!row.image) return null;
  if (isAbsolute(row.image)) return row.image;
  return join(row[LEDGER_DIR] ?? root, row.image);
}

export function validateRow(row, root = REPO_ROOT, seen = new Set()) {
  const errors = [];
  const at = row.id ?? '(no id)';
  if (!ID.test(row.id ?? '')) errors.push(`${at}: id must be a lowercase slug`);
  if (seen.has(row.id)) errors.push(`${at}: duplicate id`);
  if (!VERDICTS.includes(row.verdict))
    errors.push(`${at}: verdict must be ${VERDICTS.join(', ')}`);
  if (row.by !== undefined && !AUTHORS.includes(row.by))
    errors.push(`${at}: by must be ${AUTHORS.join(' or ')}`);
  if (row.split !== undefined && !SPLITS.includes(row.split))
    errors.push(`${at}: split must be ${SPLITS.join(' or ')}`);
  if (row.split === 'heldout' && (row.by ?? 'tim') !== 'tim')
    errors.push(`${at}: only Tim's own calls can be held out`);
  if (row.date !== undefined && !DATE.test(row.date))
    errors.push(`${at}: date must be YYYY-MM-DD`);
  for (const key of ['sourceRef', 'frame', 'asset', 'wordsNote'])
    if (row[key] !== undefined && (typeof row[key] !== 'string' || !row[key]))
      errors.push(`${at}: ${key} must be a non-empty string`);
  if (!row.words || !row.wordsSource)
    errors.push(`${at}: needs words and wordsSource`);
  if (!row.surface) errors.push(`${at}: needs surface`);
  if (!Array.isArray(row.rules))
    errors.push(`${at}: rules must be an array of ASR ids`);
  for (const rule of row.rules ?? [])
    if (!/^ASR-\d{3}$/u.test(rule)) errors.push(`${at}: bad rule id ${rule}`);
  if (existsSync(join(root, REGISTRY))) {
    const known = new Set(
      JSON.parse(readFileSync(join(root, REGISTRY), 'utf8')).rules.map(
        r => r.id
      )
    );
    for (const rule of row.rules ?? [])
      if (/^ASR-\d{3}$/u.test(rule) && !known.has(rule))
        errors.push(`${at}: unknown rule ${rule}`);
  }
  if (row.image) {
    if (!existsSync(resolveImage(row, root)))
      errors.push(`${at}: image missing ${row.image}`);
  } else if (row.imageStatus !== 'unrecoverable' || !row.imageNote) {
    errors.push(
      `${at}: no image needs imageStatus "unrecoverable" and an imageNote saying why`
    );
  }
  for (const j of row.judgeLabels ?? []) {
    if (!(j.criterion in CRITERIA) || !['defect', 'ok'].includes(j.truth))
      errors.push(`${at}: bad judge label ${JSON.stringify(j)}`);
  }
  seen.add(row.id);
  return errors;
}

export function validateAll(root = REPO_ROOT, ledger = null) {
  const seen = new Set();
  const rows = readAllTasteLabels(root, ledger);
  const errors = rows.flatMap(row => validateRow(row, root, seen));
  const held = rows.filter(r => r.split === 'heldout').length;
  if (held > HELDOUT_TARGET)
    errors.push(
      `held-out set has ${held} rows; it is frozen at ${HELDOUT_TARGET}`
    );
  return errors;
}

export function check(root = REPO_ROOT) {
  return { failures: validateAll(root).map(e => `taste-labels: ${e}`) };
}

function writeJsonl(file, rows) {
  writeFileSync(file, `${rows.map(r => JSON.stringify(r)).join('\n')}\n`);
}

/**
 * Give a private row its image once the frame is exported (e.g. from Pen on
 * the Mac). The image is copied beside the private ledger, never into the repo.
 */
export function attachImage(id, imageFile, ledger = privateLedger()) {
  if (!ledger)
    throw new Error(`set ${PRIVATE_LEDGER_ENV} to the private ledger`);
  const rows = readPrivateLabels(ledger);
  const row = rows.find(r => r.id === id);
  if (!row) throw new Error(`no taste label ${id} in ${ledger}`);
  const dir = dirname(ledger);
  mkdirSync(join(dir, 'images'), { recursive: true });
  row.image = `images/${id}${extname(imageFile)}`;
  copyFileSync(imageFile, join(dir, row.image));
  delete row.imageStatus;
  delete row.imageNote;
  const errors = validateRow(row);
  if (errors.length) throw new Error(errors.join('\n'));
  writeJsonl(ledger, rows);
  return row;
}

function cli(argv) {
  const [cmd, ...rest] = argv;
  const flag = (name, all = false) => {
    const values = [];
    rest.forEach((v, i) => {
      if (v === `--${name}`) values.push(rest[i + 1]);
    });
    return all ? values : values[0];
  };
  if (cmd === 'list') {
    for (const r of readAllTasteLabels())
      process.stdout.write(
        `${r.verdict.padEnd(7)} ${r.id}  ${r.rules.join(',')}  ${r.words.slice(0, 70)}\n`
      );
    return 0;
  }
  if (cmd === 'validate') {
    const errors = validateAll(REPO_ROOT, privateLedger());
    process.stdout.write(errors.length ? `${errors.join('\n')}\n` : 'ok\n');
    return errors.length ? 1 : 0;
  }
  if (cmd === 'attach') {
    try {
      attachImage(flag('id'), flag('image'));
      return 0;
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
  }
  if (cmd !== 'add') {
    process.stderr.write('usage: add|attach|list|validate\n');
    return 2;
  }
  const id = flag('id');
  const optional = Object.fromEntries(
    [
      ['by', flag('by')],
      ['date', flag('date')],
      ['sourceRef', flag('ref')],
      ['frame', flag('frame')],
      ['asset', flag('asset')],
    ].filter(([, v]) => v !== undefined)
  );
  const row = {
    id,
    ts: new Date().toISOString(),
    surface: flag('surface'),
    verdict: flag('verdict'),
    words: flag('words'),
    wordsSource: flag('source') ?? 'chat',
    ...optional,
    rules: (flag('rules') ?? '').split(',').filter(Boolean),
    judgeLabels: flag('judge', true).map(v => {
      const [criterion, truth] = v.split('=');
      return { criterion, truth };
    }),
  };
  const ledger = privateLedger();
  if (!ledger) {
    process.stderr.write(
      `set ${PRIVATE_LEDGER_ENV} to Tim's private ledger; verdicts never go in the public repo\n`
    );
    return 1;
  }
  const image = flag('image');
  if (image) {
    mkdirSync(join(dirname(ledger), 'images'), { recursive: true });
    row.image = `images/${id}${extname(image)}`;
    copyFileSync(image, join(dirname(ledger), row.image));
    Object.defineProperty(row, LEDGER_DIR, { value: dirname(ledger) });
  } else {
    row.imageStatus = 'unrecoverable';
    row.imageNote = flag('image-note') ?? '';
  }
  const existing = readAllTasteLabels();
  row.split = assignSplit(row, existing);
  const errors = validateRow(row, REPO_ROOT, new Set(existing.map(r => r.id)));
  if (errors.length) {
    process.stderr.write(errors.join('\n') + '\n');
    return 1;
  }
  appendFileSync(ledger, `${JSON.stringify(row)}\n`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = cli(process.argv.slice(2));

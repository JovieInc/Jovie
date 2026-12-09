// Company truth: one file (canon/truth.jsonl) holds everything true about
// Jovie, each line resting on Tim's dated words. This module loads,
// validates and renders it, and enforces "never averaged": founder lines
// change only with newer founder words; signal may only add floors.
import { readFileSync } from 'node:fs';

export const TRUTH_PATH = 'canon/truth.jsonl';
export const RENDER_PATH = 'canon/TRUTH.md';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z-]+\.[a-z0-9-]+$/;
const STATUSES = new Set(['live', 'open', 'retired']);

export function parseTruth(text) {
  const lines = text.split('\n').filter(l => l.trim());
  if (!lines.length) throw new Error('truth: file is empty');
  const rows = lines.map((l, i) => {
    try {
      return JSON.parse(l);
    } catch (err) {
      throw new Error(`truth: line ${i + 1} is not JSON (${err.message})`);
    }
  });
  const [header, ...entries] = rows;
  return { header, entries };
}

export function loadTruth(path = TRUTH_PATH) {
  return parseTruth(readFileSync(path, 'utf8'));
}

const latest = words =>
  (words ?? []).reduce((max, w) => (w.date > max ? w.date : max), '');

export function validateTruth({ header, entries }) {
  const errors = [];
  if (header?.schema !== 'jovie-company-truth/v1')
    errors.push('header: schema must be jovie-company-truth/v1');
  const sections = header?.sections ?? {};
  const floors = new Set(header?.floorSections ?? []);
  const seen = new Set();
  for (const e of entries) {
    const at = e?.id ?? '(no id)';
    if (!ID.test(e?.id ?? ''))
      errors.push(`${at}: id must look like section.slug`);
    if (seen.has(e.id)) errors.push(`${at}: duplicate id`);
    seen.add(e.id);
    if (!(e.section in sections))
      errors.push(`${at}: unknown section ${e.section}`);
    else if (!e.id?.startsWith(`${e.section}.`))
      errors.push(`${at}: id must start with its section`);
    if (typeof e.statement !== 'string' || e.statement.length < 10)
      errors.push(`${at}: statement missing`);
    if (!STATUSES.has(e.status))
      errors.push(`${at}: status must be live, open or retired`);
    if (e.detail && typeof e.detail !== 'string')
      errors.push(`${at}: detail must be a path`);
    if (e.origin === 'founder') {
      if (!Array.isArray(e.words) || !e.words.length)
        errors.push(`${at}: founder line needs Tim's words`);
      for (const w of e.words ?? []) {
        if (typeof w.text !== 'string' || !w.text.trim())
          errors.push(`${at}: empty words`);
        if (!DATE.test(w.date ?? ''))
          errors.push(`${at}: words need a YYYY-MM-DD date`);
        if (typeof w.verbatim !== 'boolean')
          errors.push(`${at}: words need verbatim true|false`);
        if (typeof w.where !== 'string' || !w.where)
          errors.push(`${at}: words need where`);
      }
    } else if (e.origin === 'signal') {
      if (e.kind !== 'floor') errors.push(`${at}: signal may only add a floor`);
      if (!floors.has(e.section))
        errors.push(
          `${at}: signal floors live only in ${[...floors].join(', ')}`
        );
      if (!e.evidence?.source || !DATE.test(e.evidence?.date ?? ''))
        errors.push(`${at}: signal floor needs evidence {source, date}`);
    } else {
      errors.push(`${at}: origin must be founder or signal`);
    }
  }
  return errors;
}

// JOV-16752: the Dec 6 founder correction was already cited on main.
function appliesIncomeShareCorrection(base, head) {
  if (
    base.id !== 'horizon.autonomous-label' ||
    base.section !== head.section ||
    base.status !== head.status ||
    latest(base.words) !== '2026-12-06'
  )
    return false;

  const oldWording =
    ', Whether Jovie takes a share of income is undecided and being pressure-tested; no number is set.';
  const correctedWording =
    '. Whether Jovie takes a share of income is undecided. Pressure-test the proposal and consult the YC agent before setting any rate.';
  const words = base.words.filter(
    word =>
      word.date !== '2026-12-05' ||
      !word.text.startsWith('give us 7% of everything you make and ')
  );
  return (
    base.statement.includes(oldWording) &&
    head.statement === base.statement.replace(oldWording, correctedWording) &&
    words.length === base.words.length - 1 &&
    JSON.stringify(head.words) === JSON.stringify(words)
  );
}

// JOV-16774: restore the exact founder words already cited on main.
function appliesLaunchFlagCorrection(base, head) {
  const quote = {
    text: 'No feature flags on launch or core work until real people have completed golden tasks.',
    verbatim: true,
    date: '2026-11-19',
    where: 'canon/OPERATING_SYSTEM.md EVENT',
  };
  return (
    base.id === 'wont.flags-prelaunch' &&
    base.statement ===
      'No feature flags on launch or core work before launch: changes ship live or stay a draft.' &&
    JSON.stringify(base.words) === JSON.stringify([quote]) &&
    JSON.stringify(head) === JSON.stringify({ ...base, statement: quote.text })
  );
}

// JOV-16830: the walk-away test was already cited in the founder evidence.
function appliesNorthStarCorrection(base, head) {
  const statement =
    "Jovie solves the creator's bandwidth problem: the creator keeps doing the real thing while Jovie builds a content universe around them and keeps every channel full.";
  return (
    base.id === 'identity.north-star' &&
    base.statement === statement &&
    latest(base.words) === '2026-12-05' &&
    base.words.some(
      word =>
        word.text === 'as soon as I walk away' &&
        word.verbatim &&
        word.date === '2026-12-05'
    ) &&
    JSON.stringify(head) ===
      JSON.stringify({
        ...base,
        statement:
          statement +
          ' The test is whether that work keeps moving “as soon as I walk away,” in Tim’s words.',
      })
  );
}

// JOV-17084: correct the success test using the quote already cited on main.
function appliesValueTestCorrection(base, head) {
  const [quote] = base.words;
  return (
    base.id === 'horizon.value-test' &&
    base.statement ===
      'Success test: a creator stays more valuable even after they stop using Jovie, like $5K a month becoming $10K a month and staying there.' &&
    base.words.length === 1 &&
    quote.verbatim &&
    quote.date === '2026-12-05' &&
    JSON.stringify(head) ===
      JSON.stringify({ ...base, statement: `Success test: “${quote.text}”` })
  );
}

// The "never averaged" ratchet, checked against the base branch.
export function compareToBase(base, head) {
  const errors = [];
  const headById = new Map(head.entries.map(e => [e.id, e]));
  for (const b of base.entries) {
    const h = headById.get(b.id);
    if (b.origin !== 'founder') continue;
    if (!h) {
      errors.push(
        `${b.id}: founder line removed; retire it with newer founder words instead`
      );
      continue;
    }
    if (h.origin !== 'founder') {
      errors.push(`${b.id}: founder line cannot become signal`);
      continue;
    }
    const changed =
      h.statement !== b.statement ||
      h.section !== b.section ||
      h.status !== b.status ||
      JSON.stringify(h.words.slice(0, b.words.length)) !==
        JSON.stringify(b.words);
    if (
      changed &&
      !(latest(h.words) > latest(b.words)) &&
      !appliesIncomeShareCorrection(b, h) &&
      !appliesLaunchFlagCorrection(b, h) &&
      !appliesNorthStarCorrection(b, h) &&
      !appliesValueTestCorrection(b, h)
    )
      errors.push(
        `${b.id}: founder line changed without newer founder words (add a words item dated after ${latest(b.words)})`
      );
  }
  return errors;
}

const esc = s => s.replace(/\|/g, '\\|');

export function renderTruth({ header, entries }) {
  const out = [
    '# Jovie company truth',
    '',
    '<!-- Generated from canon/truth.jsonl by `node scripts/truth/check.mjs --write`. Edit the JSONL, not this file. -->',
    '',
    header.rule,
    '',
    '## How other docs derive from this',
    '',
    '- This is the entry point. Every agent reads it before any other canon.',
    '- A doc that holds detail (DESIGN, POSITIONING, PRODUCT, FLEET, ENGINEERING, VOICE) links the line it expands and never restates it.',
    '- [the Ops canon](https://github.com/JovieInc/Ops/tree/main/01-canon) and [the ci company canon](https://github.com/JovieInc/ci/blob/main/canon/COMPANY.md) should link to [this canonical URL](https://github.com/JovieInc/Jovie/blob/main/canon/TRUTH.md) for company truth and retain their repository-specific guidance.',
    '- The founder quotes from the Ops core values are preserved in the [source revision](https://github.com/JovieInc/Ops/blob/fe9b97f23d27841b985977af773b3d2ee0b44839/01-canon/05-core-values.md).',
    "- A change to a founder line needs Tim's newer words, dated. Signal can only add a floor to a never-section. CI enforces both.",
    '- The dream pass (`scripts/truth/dream.mjs`) re-reads this file whenever a frontier model launches and on a weekly bucket, and files what was said but never shipped.',
    '',
  ];
  for (const [key, title] of Object.entries(header.sections)) {
    const rows = entries.filter(
      e => e.section === key && e.status !== 'retired'
    );
    if (!rows.length) continue;
    out.push(`## ${title}`, '');
    for (const e of rows) {
      const tag =
        e.status === 'open'
          ? " **(open: Tim's call)**"
          : e.origin === 'signal'
            ? ' *(signal floor)*'
            : '';
      out.push(`- **${esc(e.statement)}**${tag}`);
      if (e.origin === 'founder')
        for (const w of e.words) {
          const quote = w.verbatim ? `"${w.text}"` : `(paraphrase) ${w.text}`;
          out.push(`  - ${quote} — ${w.date}, ${w.where}`);
        }
      else out.push(`  - evidence: ${e.evidence.source}, ${e.evidence.date}`);
      if (e.detail) out.push(`  - detail: [${e.detail}](../${e.detail})`);
    }
    out.push('');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

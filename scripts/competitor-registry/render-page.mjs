#!/usr/bin/env node
/**
 * Render the interactive default-alive page from the competitor registry.
 *
 * The registry and dial observations are private (JOVIE_PRIVATE_DIR); this
 * script only reads them and writes one self-contained HTML file. The
 * projection math is inlined from projection.mjs so the page and the tests
 * run the same code.
 *
 * Usage: node scripts/competitor-registry/render-page.mjs <out.html>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const privateDir = process.env.JOVIE_PRIVATE_DIR;
if (!privateDir) {
  console.error(
    'Set JOVIE_PRIVATE_DIR to the private Ops checkout (jovie-private).'
  );
  process.exit(1);
}
const out = process.argv[2];
if (!out) {
  console.error('Usage: render-page.mjs <out.html>');
  process.exit(1);
}

const regDir = join(privateDir, 'canon/strategy/competitor-registry');
const readJsonl = f =>
  readFileSync(join(regDir, f), 'utf8')
    .split('\n')
    .filter(l => l.trim())
    .map(l => JSON.parse(l));

const KIND = {
  filing: 'filing',
  company_claim: 'company claim',
  press_estimate: 'press estimate',
  derived: 'derived',
  estimate: 'estimate',
  assumption: 'assumption',
};

const entries = readJsonl('registry.jsonl').map(e => {
  const inputs = e.inputs
    ? Object.fromEntries(
        Object.entries(e.inputs).map(([k, v]) => [
          k,
          {
            value: v.value,
            kind: KIND[v.kind] ?? v.kind,
            source: v.source ?? '',
            date: v.date ?? '',
            note: v.note ?? '',
          },
        ])
      )
    : null;
  return {
    id: e.id,
    name: e.name,
    segment: e.segment,
    role: e.calibration,
    inputs,
  };
});
const observations = readJsonl('observations.jsonl').map(o => ({
  id: o.id,
  dial: o.dial,
  value: o.value,
  kind: KIND[o.kind] ?? o.kind,
  source: o.source,
  date: o.date,
  note: o.note ?? o.quote ?? '',
}));

const projection = readFileSync(join(here, 'projection.mjs'), 'utf8').replace(
  /^export /gm,
  ''
);
const template = readFileSync(join(here, 'page-template.html'), 'utf8');
const data = JSON.stringify({ entries, observations }).replace(/</g, '\\u003c');
const html = template
  .replace('/*PROJECTION*/', () => projection)
  .replace('/*DATA*/', () => `const DATA = ${data};`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Wrote ${out} (${html.length} bytes, ${entries.length} entries)`);

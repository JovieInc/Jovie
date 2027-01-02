#!/usr/bin/env node
// Gate for the editorial-images skill (JOV-18730): a judge's answers pass only
// when every checklist line was answered yes with a note of what it saw.
// Fails closed, so a skipped line or a bare "pass" is never a pass.
//
//   node scripts/vision/photo-checklist.mjs <verdict.json>
//
// Verdict: { "photos": [{ "id", "retouch"?, "pastReject"?,
//   "answers": { "A1": { "answer": "yes|no|n/a", "note" } },
//   "worstFault"?, "fix"? }] }
// Only the lines in NA_ALLOWED may be n/a. A past reject that passes fails the
// whole run, because then the judge can't be trusted on the others.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CHECKLIST = JSON.parse(
  readFileSync(
    new URL(
      '../../.claude/skills/editorial-images/checklist.json',
      import.meta.url
    ),
    'utf8'
  )
);
/** Lines about things that may not be in the picture at all. */
const NA_ALLOWED = new Set(['D3', 'D5', 'E1']);

/** Every fault in one photo's answers, empty when it passes. */
export function photoFaults(photo) {
  const lines = photo?.retouch
    ? [...CHECKLIST.lines, ...CHECKLIST.retouchLines]
    : CHECKLIST.lines;
  const faults = [];
  for (const { id, rule } of lines) {
    const given = photo?.answers?.[id];
    const answer = String(given?.answer ?? '').toLowerCase();
    const note = String(given?.note ?? '').trim();
    if (answer === 'yes' && note) continue;
    if (answer === 'n/a' && NA_ALLOWED.has(id) && note) continue;
    const why =
      answer === 'no'
        ? note || rule
        : given
          ? `needs yes or no and a note: ${rule}`
          : `not answered: ${rule}`;
    faults.push({ id, why });
  }
  if (faults.some(fault => photo?.answers?.[fault.id]?.answer === 'no')) {
    for (const field of ['worstFault', 'fix']) {
      if (!String(photo?.[field] ?? '').trim()) {
        faults.push({
          id: field,
          why: 'a no needs one worst fault and one fix',
        });
      }
    }
  }
  return faults;
}

/** Checks a whole run; ok only when new photos pass and past rejects fail. */
export function checkRun(run) {
  const photos = Array.isArray(run?.photos) ? run.photos : [];
  const results = photos.map(photo => {
    const faults = photoFaults(photo);
    return {
      id: photo?.id ?? null,
      pastReject: Boolean(photo?.pastReject),
      pass: faults.length === 0,
      faults,
    };
  });
  const judgeMissed = results.filter(r => r.pastReject && r.pass);
  const candidates = results.filter(r => !r.pastReject);
  return {
    ok:
      candidates.length > 0 &&
      candidates.every(r => r.pass) &&
      judgeMissed.length === 0,
    judgeTrusted: judgeMissed.length === 0,
    results,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: photo-checklist.mjs <verdict.json>');
    process.exitCode = 2;
  } else {
    const out = checkRun(JSON.parse(readFileSync(file, 'utf8')));
    console.log(JSON.stringify(out, null, 2));
    process.exitCode = out.ok ? 0 : 1;
  }
}

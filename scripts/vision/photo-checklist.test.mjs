import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkRun, photoFaults } from './photo-checklist.mjs';

const { lines, retouchLines } = JSON.parse(
  readFileSync(
    new URL(
      '../../.claude/skills/editorial-images/checklist.json',
      import.meta.url
    ),
    'utf8'
  )
);

function photo(overrides = {}, extra = {}) {
  const answers = Object.fromEntries(
    lines.map(({ id }) => [id, { answer: 'yes', note: 'seen in the frame' }])
  );
  return { id: 'a', answers: { ...answers, ...overrides }, ...extra };
}

test('a photo passes only when every line is yes with a note', () => {
  assert.deepEqual(photoFaults(photo()), []);
  assert.equal(photoFaults(photo({ A1: undefined }))[0].id, 'A1');
  assert.equal(photoFaults(photo({ A1: { answer: 'yes' } }))[0].id, 'A1');
  assert.equal(photoFaults({ id: 'a', pass: true }).length, lines.length);
});

test('one no fails the photo and needs a worst fault and a fix', () => {
  const no = { A4: { answer: 'no', note: 'same window copied' } };
  assert.deepEqual(
    photoFaults(photo(no)).map(f => f.id),
    ['A4', 'worstFault', 'fix']
  );
  assert.deepEqual(
    photoFaults(photo(no, { worstFault: 'windows', fix: 'vary them' })),
    [{ id: 'A4', why: 'same window copied' }]
  );
});

test('n/a is allowed only where a thing can be absent', () => {
  const na = { answer: 'n/a', note: 'nobody in frame' };
  assert.deepEqual(photoFaults(photo({ D5: na })), []);
  assert.equal(photoFaults(photo({ A1: na }))[0].id, 'A1');
});

test('a retouch must also answer the retouch lines', () => {
  assert.deepEqual(
    photoFaults(photo({}, { retouch: true })).map(f => f.id),
    retouchLines.map(l => l.id)
  );
});

test('a past reject that passes means the judge is not trusted', () => {
  const bad = photo({ A7: { answer: 'no', note: 'a render' } });
  const good = checkRun({ photos: [photo(), { ...bad, pastReject: true }] });
  assert.equal(good.ok, true);
  const missed = checkRun({
    photos: [photo(), photo({}, { pastReject: true })],
  });
  assert.equal(missed.ok, false);
  assert.equal(missed.judgeTrusted, false);
  assert.equal(checkRun({ photos: [] }).ok, false);
});

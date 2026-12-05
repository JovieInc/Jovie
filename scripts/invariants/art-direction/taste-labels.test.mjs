import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  assignSplit,
  attachImage,
  check,
  HELDOUT_TARGET,
  PRIVATE_LEDGER_ENV,
  privateLedger,
  readAllTasteLabels,
  readPrivateLabels,
  readTasteLabels,
  resolveImage,
  splitBucket,
  validateAll,
  validateRow,
} from './taste-labels.mjs';

const good = {
  id: 'some-frame',
  surface: 'homepage',
  verdict: 'reject',
  words: 'cheap',
  wordsSource: 'chat',
  rules: ['ASR-023'],
  imageStatus: 'unrecoverable',
  imageNote: 'gone',
  judgeLabels: [],
};

test("the checked-in dataset validates and carries tonight's seed cases", () => {
  assert.deepEqual(check().failures, []);
  const ids = readTasteLabels().map(r => r.id);
  for (const id of [
    'stage-mic-homepage-pass',
    'woman-portrait-homepage',
    'oversized-marketing-type',
    'artist-first-homepage-reclassified',
    'desktop-profile-a3',
    'dial-final',
    'release-hero-square-cover',
  ]) {
    assert.ok(ids.includes(id), id);
  }
  assert.ok(
    readTasteLabels().some(r => r.verdict === 'approve') &&
      readTasteLabels().some(r => r.verdict === 'reject')
  );
});

test("deliberate red: a label without Tim's words, a verdict, or a reason for a missing image fails", () => {
  const root = mkdtempSync(join(tmpdir(), 'taste-'));
  assert.deepEqual(validateRow(good, root), []);
  assert.ok(validateRow({ ...good, words: '' }, root).length);
  assert.ok(validateRow({ ...good, verdict: 'meh' }, root).length);
  assert.ok(validateRow({ ...good, imageNote: '' }, root).length);
  assert.ok(validateRow({ ...good, rules: ['nope'] }, root).length);
  assert.ok(
    validateRow(
      { ...good, image: 'docs/x.jpg', imageStatus: undefined },
      root
    ).some(e => e.includes('image missing'))
  );
  assert.ok(
    validateRow(
      { ...good, judgeLabels: [{ criterion: 'vibes', truth: 'defect' }] },
      root
    ).length
  );
});

test('unknown rule ids fail when the registry exists', () => {
  const root = mkdtempSync(join(tmpdir(), 'taste-'));
  mkdirSync(join(root, 'docs/design-system'), { recursive: true });
  writeFileSync(
    join(root, 'docs/design-system/anti-slop-rules.json'),
    JSON.stringify({ rules: [{ id: 'ASR-001' }] })
  );
  assert.ok(
    validateRow({ ...good, rules: ['ASR-023'] }, root).some(e =>
      e.includes('unknown rule')
    )
  );
  assert.deepEqual(validateRow({ ...good, rules: ['ASR-001'] }, root), []);
});

test('fix verdicts, authors, dates and splits validate; bad values fail', () => {
  const root = mkdtempSync(join(tmpdir(), 'taste-'));
  const row = {
    ...good,
    verdict: 'fix',
    by: 'tim',
    date: '2026-12-04',
    split: 'heldout',
    asset: 'hero',
    frame: 'H3',
    sourceRef: 'chat',
  };
  assert.deepEqual(validateRow(row, root), []);
  assert.ok(validateRow({ ...row, by: 'someone' }, root).length);
  assert.ok(validateRow({ ...row, split: 'test' }, root).length);
  assert.ok(validateRow({ ...row, date: 'Dec 4' }, root).length);
  assert.ok(validateRow({ ...row, asset: '' }, root).length);
  assert.ok(
    validateRow({ ...row, by: 'agent' }, root).some(e =>
      e.includes("only Tim's own calls")
    )
  );
});

test('held-out assignment is stable, skips agent rows, and freezes at the target', () => {
  assert.equal(splitBucket('abc'), splitBucket('abc'));
  assert.equal(assignSplit({ id: 'x', by: 'agent' }, []), 'library');
  const full = Array.from({ length: HELDOUT_TARGET }, (_, i) => ({
    id: `h-${i}`,
    split: 'heldout',
  }));
  for (const id of ['a-row', 'b-row', 'c-row', 'd-row'])
    assert.equal(assignSplit({ id }, full), 'library');
  const ids = Array.from({ length: 200 }, (_, i) => `row-${i}`);
  const held = ids.filter(id => assignSplit({ id }, []) === 'heldout').length;
  assert.ok(held > 70 && held < 130, `about half held out, got ${held}`);
});

const privateFixture = () => {
  const dir = mkdtempSync(join(tmpdir(), 'taste-private-'));
  const ledger = join(dir, 'labels.jsonl');
  writeFileSync(
    ledger,
    `${JSON.stringify({ ...good, id: 'private-frame', verdict: 'fix', by: 'tim', date: '2026-12-04', split: 'library' })}\n`
  );
  return { dir, ledger };
};

test("Tim's verdicts live in a private ledger outside the repo, merged only when configured", () => {
  const { ledger } = privateFixture();
  assert.equal(privateLedger({}), null);
  assert.equal(privateLedger({ [PRIVATE_LEDGER_ENV]: ledger }), ledger);
  const pub = readTasteLabels();
  assert.equal(readAllTasteLabels(undefined, null).length, pub.length);
  const all = readAllTasteLabels(undefined, ledger);
  assert.equal(all.length, pub.length + 1);
  assert.deepEqual(validateAll(undefined, ledger), []);
  assert.ok(
    pub.every(r => r.split),
    'every public row has a frozen split'
  );
  assert.ok(
    !pub.some(r => r.date === '2026-12-04'),
    'no imagery verdicts in the public ledger'
  );
});

test('attach copies the frame beside the private ledger, never into the repo', () => {
  const { dir, ledger } = privateFixture();
  const img = join(dir, 'frame.png');
  writeFileSync(img, 'png');
  const row = attachImage('private-frame', img, ledger);
  assert.equal(row.image, 'images/private-frame.png');
  assert.equal(row.imageStatus, undefined);
  const [stored] = readPrivateLabels(ledger);
  assert.equal(resolveImage(stored), join(dir, 'images/private-frame.png'));
  assert.deepEqual(validateRow(stored), []);
  assert.throws(() => attachImage('nope', img, ledger), /no taste label/u);
  assert.throws(
    () => attachImage('private-frame', img, null),
    /JOVIE_TASTE_LEDGER/u
  );
});

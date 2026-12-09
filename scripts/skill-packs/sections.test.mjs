import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { planMerge } from './freshness.mjs';
import { scopeTree } from './trees.mjs';

const tree = entries =>
  new Map(
    Object.entries(entries).map(([file, text]) => [
      file,
      { mode: '100644', data: Buffer.from(text) },
    ])
  );

test('gstack updates retained prose without overwriting Jovie-owned sections or removing its referenced specialist', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'skill-sections-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const file = 'review/checklist.md';
  const specialist = 'review/specialists/red-team.md';
  const local = 'Jovie still uses this checklist.\n';
  const manifest = JSON.parse(
    readFileSync(new URL('./packs.json', import.meta.url))
  );
  const { scope } = manifest.packs.find(pack => pack.name === 'gstack');
  const checklist = (timing, data) =>
    `## Review\n${timing}\n#### Data Safety\n${data}\n`;
  const upstream = revision =>
    `#### Gate Integrity\nUse upstream gate ${revision}.\n\n#### Timing-Dependent Tests\nUse upstream timer ${revision}.\n`;
  const ours = '#### Timing-Dependent Tests\nUse an injected clock.\n';
  const base = tree({
    [file]: checklist(upstream(1), 'Check deletes.'),
    [specialist]: local,
  });
  const theirs = tree({ [file]: checklist(upstream(2), 'Check updates.') });
  const plan = planMerge({
    baseTree: scopeTree(base, scope),
    oursTree: tree({
      [file]: checklist(ours, 'Check deletes.'),
      [specialist]: local,
    }),
    theirsTree: scopeTree(theirs, scope),
    scratch,
  });
  assert.deepEqual(plan.conflicts, []);
  assert.equal(
    plan.merged.get(file)?.data.toString(),
    checklist(ours, 'Check updates.')
  );
  assert.equal(plan.merged.get(specialist)?.data.toString(), local);
});

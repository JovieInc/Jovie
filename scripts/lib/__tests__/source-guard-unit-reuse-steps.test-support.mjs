import assert from 'node:assert/strict';
import {
  fixture,
  guardName,
  restored,
  transaction,
} from './source-guard-dependency-generation.test-support.mjs';

/** @param {{ name: string, row: {role: string, shard: string, parity_group?: string}, reuse: string, web: string, ci: string, typecheck: string, remaining: string }} input */
export function unitStepEnabledOnReuse({
  name,
  row,
  reuse,
  web,
  ci,
  typecheck,
  remaining,
}) {
  if (reuse === 'true') return false;
  if (name === guardName || name === 'Prepare merged source guard generation')
    return row.role === 'source-contracts';
  if (name === 'Fetch head and base history only')
    return (
      row.role !== 'guard-unit' &&
      row.role !== 'source-contracts' &&
      row.parity_group !== 'typecheck'
    );
  if (name === 'Fetch Aff tip and base history after restore')
    return (
      row.role === 'guard-unit' ||
      row.role === 'source-contracts' ||
      row.parity_group === 'typecheck'
    );
  if (name === 'Setup Node.js and pnpm')
    return (
      row.role === 'guard-unit' ||
      row.role === 'source-contracts' ||
      row.parity_group === 'typecheck' ||
      (row.parity_group === 'remaining' && remaining === 'true') ||
      (row.shard === 'contracts' && ci === 'true')
    );
  if (name === 'Setup Playwright warm path')
    return row.parity_group === 'remaining' && web === 'true';
  if (name === 'Setup Playwright warm path before source contracts')
    return row.role === 'source-contracts';
  return true;
}

export function proveAllGuardWorkers(t) {
  const f = fixture(t);
  const eventBase = f.git('rev-parse', `${f.base}^`);
  f.git('switch', '-q', 'main');
  f.write('base-only.txt', 'a later base must not change this flight\n');
  f.git('add', 'base-only.txt');
  f.git('commit', '-qm', 'advance after resolved snapshot');
  f.git('update-ref', 'refs/remotes/origin/main', f.git('rev-parse', 'HEAD'));
  f.git('checkout', '-q', '--detach', f.head);
  for (let index = 1; index <= 8; index += 1) {
    const result = transaction(f, { shard: `${index}/8`, eventBase });
    assert.equal(result.failed, false, result.text);
    restored(f);
  }
  assert.deepEqual(
    f.guards().map(row => row.shard),
    Array.from({ length: 8 }, (_, index) => `${index + 1}/8`)
  );
  for (const row of f.guards()) {
    assert.equal(row.trustedBase, f.base);
    assert.equal(row.baseSource, 'new main source\n');
    assert.equal(row.dependencyInputDigest, f.headDigest);
  }
}

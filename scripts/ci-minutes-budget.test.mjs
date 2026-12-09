import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./ci-minutes-budget.mjs', import.meta.url)
);
const linux = {
  date: '2026-11-09',
  product: 'Actions',
  sku: 'Actions Linux',
  unitType: 'Minutes',
  repositoryName: 'JovieInc/Jovie',
  quantity: 386083,
  netAmount: 0,
};

function run(usage) {
  return spawnSync(process.execPath, [script, '2026-11', '-'], {
    input: JSON.stringify(usage),
    encoding: 'utf8',
  });
}

test('sums measured minutes even on zero-cost rows and excludes other repositories and SKUs', () => {
  const result = run({
    usageItems: [
      linux,
      {
        ...linux,
        date: '2026-11-10',
        sku: 'actions_linux',
        repositoryName: 'Jovie',
        quantity: 17,
      },
      { ...linux, sku: 'actions_macos', quantity: 6890 },
      { ...linux, repositoryName: 'LogYourBody' },
      { ...linux, sku: 'actions_storage' },
      { ...linux, product: 'Other' },
    ],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /Linux \| 386100 \| 296987 \| 386083 \| Breach \(\+17\)/
  );
  assert.match(result.stdout, /macOS \| 6890 \| 5300 \| 6890 \| Within budget/);
  assert.match(result.stdout, /comment on JOV-17164/);
});

test('budget equality stays within budget and a missing platform contributes zero', () => {
  const result = run({ usageItems: [linux] });
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /Linux \| 386083 \| 296987 \| 386083 \| Within budget/
  );
  assert.match(result.stdout, /macOS \| 0 \| 5300 \| 6890 \| Within budget/);
  assert.doesNotMatch(result.stdout, /comment on/);
});

test('rejects missing usage, invalid quantities, unexpected units and mismatched months', () => {
  for (const usage of [
    {},
    { usageItems: [] },
    { usageItems: [{ ...linux, quantity: null }] },
    { usageItems: [{ ...linux, unitType: 'Hours' }] },
    { usageItems: [{ ...linux, date: '2026-12-01' }] },
  ]) {
    const result = run(usage);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(
      result.stderr,
      /report with usageItems|No standard hosted runner minutes|Invalid Jovie/
    );
  }
});

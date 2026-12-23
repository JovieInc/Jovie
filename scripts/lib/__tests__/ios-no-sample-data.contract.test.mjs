import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The iOS CI lane runs this same lint over the real app sources.
const LINT = fileURLToPath(
  new URL('../../ios-best-practices-lint.sh', import.meta.url)
);
const RULE = '[no-sample-data-in-app]';

function lint(target) {
  const { status, stdout } = spawnSync('bash', [LINT, target], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: '' },
  });
  return { status, stdout };
}

function lintSource(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'ios-sample-data-'));
  try {
    writeFileSync(join(dir, name), source);
    return lint(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('JOV-17976: sample assets, sample responses and hashed stats each fail the lint', () => {
  for (const source of [
    'let assets = isEmpty ? [] : LibraryFeed.previewAssets\n',
    'homeData.showFixture(audience: .loaded(.preview), calendar: nil)\n',
    'let visits = abs(item.entityID.hashValue) % 900\n',
  ]) {
    const result = lintSource('RootView.swift', source);
    assert.equal(result.status, 1, `lint passed: ${source}`);
    assert.ok(result.stdout.includes(RULE), result.stdout);
  }
});

test('JOV-17976: the fixtures file and similarly named members stay allowed', () => {
  assert.equal(
    lintSource('LaunchFixtures.swift', 'return LibraryFeed.previewAssets\n')
      .status,
    0
  );
  assert.equal(
    lintSource('CameraView.swift', 'view.previewLayer.session = session\n')
      .status,
    0
  );
});

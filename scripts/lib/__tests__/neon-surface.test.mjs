import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeNeonSurface,
  MANIFEST_PATH,
  renderManifest,
} from '../../ci-neon-surface.mjs';

const DETECT = '.github/scripts/detect-ci-path-changes.sh';

function runNeonSelection(changedFiles) {
  const script = readFileSync(DETECT, 'utf8');
  const start = script.indexOf('NEON_PATTERN=');
  const end = script.indexOf('# Fork guard');
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'neon-')), 'out');
  const result = spawnSync('bash', ['-c', `${script.slice(start, end)}`], {
    env: { ...process.env, CHANGED_FILES: changedFiles, GITHUB_OUTPUT: out },
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  return readFileSync(out, 'utf8').trim();
}

describe('Database Certification path selection (JOV-17405)', () => {
  it('keeps the generated integration surface current', () => {
    expect(readFileSync(MANIFEST_PATH, 'utf8')).toBe(
      renderManifest(computeNeonSurface())
    );
  });

  it('covers the sources the failing outcome tests exercised', () => {
    const surface = readFileSync(MANIFEST_PATH, 'utf8').split('\n');
    for (const file of [
      'apps/web/lib/chat/tools/retouch-image.ts',
      'apps/web/lib/validation/schemas/notifications.ts',
      'apps/web/app/api/account/email/route.ts',
    ]) {
      expect(surface).toContain(file);
    }
  });

  it('selects the merge-group database job for a source an integration test imports', () => {
    expect(runNeonSelection('apps/web/lib/chat/tools/retouch-image.ts')).toBe(
      'run_neon=true'
    );
  });

  it('still selects it for the existing allowlist paths', () => {
    expect(runNeonSelection('apps/web/lib/db/schema/auth.ts')).toBe(
      'run_neon=true'
    );
  });

  it('skips it when no changed file reaches an integration test', () => {
    expect(runNeonSelection('docs/entitlements/inventory.md')).toBe(
      'run_neon=false'
    );
  });
});

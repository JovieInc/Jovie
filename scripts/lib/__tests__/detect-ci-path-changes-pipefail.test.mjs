import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * detect-ci-path-changes.sh runs under pipefail. A change list piped into an
 * early-exit grep takes SIGPIPE once it outgrows the pipe buffer, and the match
 * reads as no match: merge-group run 49678429379 classified a group adding
 * integration tests as docs-only and skipped its gates (JOV-17497).
 */
const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const DETECT_SCRIPT = readFileSync(
  resolve(REPO_ROOT, '.github/scripts/detect-ci-path-changes.sh'),
  'utf8'
);

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function block(start, end) {
  const from = DETECT_SCRIPT.indexOf(start);
  const to = DETECT_SCRIPT.indexOf(end, from);
  expect(from).toBeGreaterThanOrEqual(0);
  expect(to).toBeGreaterThan(from);
  return DETECT_SCRIPT.slice(from, to);
}

function run(script, changedFiles) {
  const temp = mkdtempSync(join(tmpdir(), 'detect-paths-pipefail-'));
  roots.push(temp);
  const output = join(temp, 'outputs');
  writeFileSync(output, '');
  const result = spawnSync(
    'bash',
    ['-c', `set -euo pipefail\nemit_ci_lanes() { :; }\n${script}`],
    {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        CHANGED_FILES: changedFiles,
        GITHUB_OUTPUT: output,
        RUNNER_TEMP: temp,
      },
      encoding: 'utf8',
    }
  );
  expect(result.status, result.stderr).toBe(0);
  return readFileSync(output, 'utf8');
}

function largeChangeList(codeFile) {
  const docs = Array.from(
    { length: 4000 },
    (_, i) => `docs/archive/note-${String(i).padStart(5, '0')}.md`
  );
  const changed = [codeFile, ...docs].join('\n');
  expect(changed.length).toBeGreaterThan(64 * 1024);
  return changed;
}

describe('detect-ci-path-changes under pipefail', () => {
  it('never pipes a change list into an early-exit grep', () => {
    expect(DETECT_SCRIPT).not.toMatch(/echo "\$[A-Z_]+" \| grep -[a-zA-Z]*q/);
    expect(DETECT_SCRIPT).not.toMatch(/\| grep -q \./);
  });

  it('keeps a change list larger than the pipe buffer out of the docs-only exit', () => {
    const outputs = run(
      block('# CHANGELOG.md is customer-facing', '# Build paths'),
      largeChangeList('apps/web/lib/db/index.ts')
    );
    expect(outputs).toContain('has_code_changes=true');
    expect(outputs).not.toContain('has_code_changes=false');
  });

  it('selects path-gated lanes from a change list larger than the pipe buffer', () => {
    const outputs = run(
      block('# Build paths', '# Fork guard'),
      largeChangeList('apps/web/drizzle/migrations/0001_example.sql')
    );
    expect(outputs).toContain('run_neon=true');
    expect(outputs).toContain('run_drizzle=true');
  });
});

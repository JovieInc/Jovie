// ci-lane: script-contract-vitest group=golden-path-source-scope-edges
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fixture, gate } from './golden-path-source-scope.test-support.mjs';

it('runs only lock self-tests for a verified unrelated source delta', () => {
  const r = gate(fixture());
  expect(r.status, r.stderr).toBe(0);
  expect(r.calls).toHaveLength(1);
  expect(r.calls[0]).not.toContain('@jovie/web');
  expect(r.receipt.testFiles).toEqual([]);
  expect(r.receipt.sourceScope.verified).toBe(true);
});
for (const path of [
  'apps/web/app/start/page.tsx',
  'apps/web/lib/auth/session.ts',
  'apps/web/app/(home)/page.tsx',
  'packages/ui/Button.tsx',
  'pnpm-lock.yaml',
  '.github/workflows/ci.yml',
  'scripts/ci-fast-lanes.mjs',
  'unknown/new.ts',
]) {
  it(`keeps product tests for affected/shared/unknown input: ${path}`, () => {
    const r = gate(fixture([path]));
    expect(r.status).toBe(0);
    expect(r.calls).toHaveLength(2);
    expect(r.calls[0]).toContain('@jovie/web');
  });
}
it('does not use caller-provided changed files as absence proof', () => {
  const r = gate(fixture(['apps/web/app/start/page.tsx']), {
    GOLDEN_PATH_CHANGED_FILES: 'docs/company/safe.md',
    GITHUB_EVENT_NAME: '',
  });
  expect(r.calls).toHaveLength(2);
});
it('covers earlier golden-path entries in a docs-only merge-group tail', () => {
  const f = fixture(['apps/web/app/start/page.tsx']);
  const previous = f.head;
  mkdirSync(join(f.dir, 'docs/company'), { recursive: true });
  writeFileSync(join(f.dir, 'docs/company/a.md'), 'tail');
  f.git('add', '.');
  f.git('commit', '-qm', 'queue tail');
  f.head = f.git('rev-parse', 'HEAD');
  f.event = {
    merge_group: {
      base_sha: previous,
      head_sha: f.head,
      base_ref: 'refs/heads/main',
    },
  };
  const r = gate(f, { GITHUB_EVENT_NAME: 'merge_group' });
  expect(r.calls).toHaveLength(2);
  expect(r.receipt.sourceScope.files).toContain('apps/web/app/start/page.tsx');
});
it('keeps self-test failure blocking even for unrelated source', () => {
  const r = gate(fixture(), { FIXTURE_TEST_EXIT: '1' });
  expect(r.status).toBe(1);
  expect(r.receipt.ok).toBe(false);
});

for (const path of [
  'scripts/lib/ci-metrics-compute.mjs',
  'scripts/lib/__tests__/ci-metrics-compute.test.mjs',
  'scripts/lib/ci-rounds.mjs',
  'scripts/lib/__tests__/ci-rounds.test.mjs',
  'content/investors/update.md',
  'apps/web/app/(marketing)/about/page.tsx',
  'apps/web/app/(marketing)/support/SupportContent.tsx',
]) {
  it(`selects only self-tests for isolated unrelated path: ${path}`, () => {
    const r = gate(fixture([path]));
    expect(r.status, r.stderr).toBe(0);
    expect(r.calls).toHaveLength(1);
  });
}
it('treats an empty delta as unknown applicability', () => {
  expect(gate(fixture([])).calls).toHaveLength(2);
});
it('fails closed on unavailable current base', () => {
  const f = fixture();
  f.git('remote', 'remove', 'origin');
  expect(gate(f).calls).toHaveLength(2);
});
it('fails closed on unavailable event base', () => {
  const f = fixture();
  f.event.pull_request.base.sha = 'a'.repeat(40);
  expect(gate(f).calls).toHaveLength(2);
});
it('fails closed on malformed event identity', () => {
  const f = fixture();
  f.event.pull_request.head.sha = '--bad';
  expect(gate(f).calls).toHaveLength(2);
});
it('does not mistake a one-parent checkout for the synthetic merge', () => {
  const f = fixture();
  f.event.pull_request.head.sha = f.base;
  expect(gate(f).calls).toHaveLength(2);
});
it('rejects dirty tracked source as absence proof', () => {
  const f = fixture();
  writeFileSync(join(f.dir, 'README.md'), 'dirty');
  expect(gate(f).calls).toHaveLength(2);
});
it('covers current base drift even when the event delta is unrelated', () => {
  const f = fixture();
  f.git('checkout', '-q', 'main');
  mkdirSync(join(f.dir, 'apps/web/lib/auth'), { recursive: true });
  writeFileSync(join(f.dir, 'apps/web/lib/auth/a.ts'), 'drift');
  f.git('add', 'apps/web/lib/auth/a.ts');
  f.git('commit', '-qm', 'base advanced');
  f.git('checkout', '-q', 'candidate');
  const r = gate(f);
  expect(r.calls).toHaveLength(2);
  expect(r.receipt.sourceScope.files).toContain('apps/web/lib/auth/a.ts');
});
it('accepts an exact synthetic PR merge with both event parents', () => {
  const f = fixture();
  f.git('checkout', '-q', 'main');
  f.git('merge', '--no-ff', '-qm', 'synthetic', 'candidate');
  const synthetic = f.git('rev-parse', 'HEAD');
  const r = gate(f, { GITHUB_SHA: synthetic });
  expect(r.calls).toHaveLength(1);
  expect(r.receipt.sourceScope.head).toBe(synthetic);
});
it('keeps deleted and renamed golden-path paths in the union', () => {
  const f = fixture(['apps/web/lib/auth/a.ts']);
  f.git('branch', '-f', 'main', f.head);
  f.event.pull_request.base.sha = f.head;
  mkdirSync(join(f.dir, 'docs/company'), { recursive: true });
  f.git('mv', 'apps/web/lib/auth/a.ts', 'docs/company/moved.md');
  f.git('commit', '-qm', 'move');
  f.head = f.git('rev-parse', 'HEAD');
  f.event.pull_request.head.sha = f.head;
  const r = gate(f);
  expect(r.calls).toHaveLength(2);
  expect(r.receipt.sourceScope.files).toContain('apps/web/lib/auth/a.ts');
});

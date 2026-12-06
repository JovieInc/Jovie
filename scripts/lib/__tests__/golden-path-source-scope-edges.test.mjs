// ci-lane: script-contract-vitest group=golden-path-source-scope-edges
import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { validateReceipt } from '../golden-path-lock.mjs';
import { unrelatedToGoldenPath } from '../golden-path-source-scope.mjs';
import {
  fixture,
  gate,
  root,
} from './golden-path-source-scope.test-support.mjs';

for (const path of [
  'scripts/lanes/gh_app_token.py',
  'scripts/lanes/execution_attempt.py',
  'scripts/lanes/new.py',
  'scripts/backlog-orchestrator/new.mjs',
  'scripts/fleet-gate/new.mjs',
  'scripts/verification/new.py',
  'apps/web/lib/billing/check.ts',
  'apps/web/components/marketing/Header.tsx',
  'apps/web/app/(marketing)/layout.tsx',
  'apps/web/app/(marketing)/unknown/page.tsx',
  'scripts/lanes/package.json',
  'scripts/lanes/vitest.config.mjs',
  'scripts/golden-path-lock.mjs',
  'scripts/lib/golden-path-source-scope.mjs',
  'scripts/prod-cert.mjs',
  'scripts/lib/prod-cert-probes.mjs',
  'apps/web/lib/ovie/certifications/golden-path-status.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-ledger.ts',
  'apps/web/lib/acquisition/eligibility.ts',
  'apps/web/lib/acquisition/eligibility-cache.ts',
  'apps/web/lib/acquisition/eligibility.server.ts',
  'apps/web/data/marketing/routeManifest.ts',
]) {
  it(`retains coverage for shared/config/unknown neighbor: ${path}`, () => {
    const r = gate(fixture([path]));
    expect(r.calls).toHaveLength(2);
  });
}

it('rejects ambiguous or malformed paths rather than normalizing them into exclusions', () => {
  for (const path of [
    null,
    '',
    '/docs/company/a.md',
    'docs/company/../a.md',
    'docs//company/a.md',
    './docs/company/a.md',
    'docs\\company\\a.md',
    'docs/company/a\n.md',
    'scripts/lanes/requirements.txt',
  ])
    expect(unrelatedToGoldenPath(path)).toBe(false);
});
it('rejects a passing omission receipt without its source and self-test evidence', () => {
  const r = gate(fixture()).receipt;
  for (const bad of [
    { ...r, sourceScope: undefined },
    { ...r, sourceScope: { ...r.sourceScope, files: [] } },
    {
      ...r,
      sourceScope: { ...r.sourceScope, files: ['apps/web/app/start/page.tsx'] },
    },
    { ...r, checks: [] },
    { ...r, checks: {} },
    { ...r, testFiles: ['unexpected'] },
    { ...r, checks: r.checks.map(check => ({ ...check, ok: false })) },
  ])
    expect(validateReceipt(bad).ok).toBe(false);
});

it('fails closed if the target branch moves while collecting the diff', () => {
  const f = fixture();
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  writeFileSync(
    join(f.bin, 'git'),
    `#!/usr/bin/env node
const {spawnSync}=require('node:child_process'); const args=process.argv.slice(2);
if(args[0]==='diff') spawnSync(${JSON.stringify(realGit)}, ['update-ref','refs/heads/main',${JSON.stringify(f.head)}], {stdio:'inherit'});
const result=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'}); process.exit(result.status ?? 1);
`
  );
  chmodSync(join(f.bin, 'git'), 0o755);
  const r = gate(f, {}, false);
  expect(r.receipt.sourceScope.verified).toBe(false);
  expect(r.calls).toHaveLength(2);
});
it('fails closed on an incomplete changed-path stream', () => {
  const f = fixture();
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  writeFileSync(
    join(f.bin, 'git'),
    `#!/usr/bin/env node
const {spawnSync}=require('node:child_process'); const args=process.argv.slice(2);
if(args[0]==='diff') { process.stdout.write('docs/company/a.md'); process.exit(0); }
const result=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'}); process.exit(result.status ?? 1);
`
  );
  chmodSync(join(f.bin, 'git'), 0o755);
  const r = gate(f, {}, false);
  expect(r.receipt.sourceScope.verified).toBe(false);
  expect(r.calls).toHaveLength(2);
});
it('keeps pure CI measurement dependencies outside product source', () => {
  const references = execFileSync(
    'git',
    [
      'grep',
      '-l',
      '-e',
      'ci-rounds.mjs',
      '-e',
      'ci-metrics-compute.mjs',
      '--',
      '*.mjs',
      '*.js',
      '*.ts',
      '*.tsx',
    ],
    { maxBuffer: 256 * 1024 * 1024, cwd: root, encoding: 'utf8' }
  )
    .trim()
    .split('\n')
    .sort();
  expect(references).toEqual(
    [
      'scripts/lib/__tests__/ci-metrics-compute.test.mjs',
      'scripts/lib/__tests__/ci-rounds.test.mjs',
      'scripts/lib/__tests__/golden-path-source-scope-edges.test.mjs',
      'scripts/lib/__tests__/golden-path-source-scope.test.mjs',
      'scripts/lib/golden-path-source-scope.mjs',
      'scripts/lib/merge-queue-guard.mjs',
      'scripts/preflight-changed.mjs',
      'scripts/shipping-slo-report.mjs',
    ].sort()
  );
});

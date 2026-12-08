import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BUDGET_FIXTURE = `
import assert from 'node:assert/strict';
assert.deepEqual(process.argv.slice(2), ['--local']);
console.error('fixture tree exceeds byte budget');
process.exit(17);
`;

export function installPrePushBudgetRejectFixture(repoRoot) {
  const root = mkdtempSync(join(tmpdir(), 'pre-push-budget-'));
  for (const directory of ['scripts/hooks', 'scripts/lib', 'bin'])
    mkdirSync(join(root, directory), { recursive: true });
  for (const file of ['pre-push-gate.sh', 'resolve-repo-node.sh'])
    copyFileSync(
      join(repoRoot, 'scripts/hooks', file),
      join(root, 'scripts/hooks', file)
    );
  copyFileSync(join(repoRoot, '.nvmrc'), join(root, '.nvmrc'));
  writeFileSync(
    join(root, 'scripts/hooks/pr-size-local.mjs'),
    'process.exit(0)\n'
  );
  writeFileSync(
    join(root, 'scripts/hooks/company-size-local.sh'),
    '#!/usr/bin/env bash\nexit 0\n',
    { mode: 0o755 }
  );
  writeFileSync(
    join(root, 'scripts/lib/projected-tree-budget.mjs'),
    BUDGET_FIXTURE
  );
  writeFileSync(join(root, 'bin/pnpm'), '#!/usr/bin/env bash\nexit 0\n', {
    mode: 0o755,
  });
  return root;
}

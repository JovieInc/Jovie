import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = resolve(
  ROOT,
  'scripts/invariants/typecheck-instantiation-guard.mjs'
);

describe('JOV-INV-049 typecheck instantiation guard', () => {
  it('passes on the current validation schemas', () => {
    execFileSync(process.execPath, [SCRIPT], { cwd: ROOT, stdio: 'pipe' });
  });
});

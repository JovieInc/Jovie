import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { ApprovedCompileExamples } from './scenarios';

const repoRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..'
);

describe('design-system compile-time scenarios', () => {
  it('exports approved fixtures for the typecheck harness', () => {
    ApprovedCompileExamples();
  });

  it('typechecks positive and negative compile-time cases', () => {
    execFileSync('node', ['scripts/typecheck-design-system-enforcement.mjs'], {
      cwd: repoRoot,
      stdio: 'pipe',
    });
  });
});

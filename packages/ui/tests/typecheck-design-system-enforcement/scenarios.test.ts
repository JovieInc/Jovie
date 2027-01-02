import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ApprovedCompileExamples,
  approvedMultiTokenClass,
  approvedTokenClass,
} from './scenarios';

const repoRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..'
);

describe('design-system compile-time scenarios', () => {
  it('exports approved fixtures for the typecheck harness', () => {
    expect(approvedTokenClass).toBe('text-primary-token');
    expect(approvedMultiTokenClass).toBe('mt-6 w-full');
    expect(ApprovedCompileExamples()).toBeTruthy();
  });

  it('typechecks positive and negative compile-time cases', () => {
    const out = execFileSync(
      'node',
      ['scripts/typecheck-design-system-enforcement.mjs'],
      { cwd: repoRoot, encoding: 'utf8' }
    );
    expect(out).toContain('[typecheck-design-system-enforcement] PASS');
  });
});

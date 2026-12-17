import { describe, expect, it } from 'vitest';

import {
  applyProdBlockingGitOps,
  isPermissionDenied,
  permissionDeniedText,
} from '../prod-blocking-shipping-handoff.mjs';

describe('prod-blocking-shipping-handoff', () => {
  it('detects GitHub permission denial', () => {
    expect(permissionDeniedText('HTTP 403 Forbidden')).toBe(true);
    expect(
      isPermissionDenied({ ok: false, stderr: 'resource not accessible' })
    ).toBe(true);
  });

  it('clears holds, adds compounding, and updates branch', () => {
    const calls = [];
    const ghArgs = args => {
      calls.push(args);
      return { ok: true };
    };
    const result = applyProdBlockingGitOps(ghArgs, {
      repo: 'JovieInc/Jovie',
      prNumber: 42,
    });
    expect(result.ok).toBe(true);
    expect(calls.some(c => c.join(' ').includes('lane-fix-red'))).toBe(true);
    expect(calls.some(c => c.join(' ').includes('compounding'))).toBe(true);
    expect(calls.some(c => c.join(' ').includes('update-branch'))).toBe(true);
  });
});

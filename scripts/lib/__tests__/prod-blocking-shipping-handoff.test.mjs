import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
      return { ok: true, stdout: 'blocked\n' };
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

  it.each(['clean', 'unstable', 'has_hooks', 'unknown'])(
    'keeps the head of a %s pull request, so its checks still count',
    state => {
      const calls = [];
      const result = applyProdBlockingGitOps(
        args => {
          calls.push(args.join(' '));
          return { ok: true, stdout: `${state}\n` };
        },
        { repo: 'JovieInc/Jovie', prNumber: 42 }
      );
      expect(result.ok).toBe(true);
      expect(calls.join('\n')).not.toContain('update-branch');
    }
  );

  // Both failed on #30036 and #30024 (Dec 27, 2026), and nothing had run them.
  const root = resolve(import.meta.dirname, '../../..');
  const workflow = name =>
    readFileSync(join(root, '.github/workflows', name), 'utf8');

  it('runs the hosted step with commands the real gh accepts', () => {
    const { load } = createRequire(import.meta.url)('js-yaml');
    const step = load(
      workflow('prod-blocking-shipping-handoff.yml')
    ).jobs.recover.steps.find(item =>
      item.run?.includes('dispatchGreenEnroll')
    );
    const bin = realpathSync(mkdtempSync(join(tmpdir(), 'handoff-')));
    try {
      writeFileSync(
        join(bin, 'gh'),
        `#!/bin/sh
echo "$*" >> "${bin}/calls"
if [ "$1" = api ]; then
  case " $* " in *" -R "*) echo "unknown shorthand flag: 'R' in -R" >&2; exit 1;; esac
  echo clean
fi
`,
        { mode: 0o755 }
      );
      const done = spawnSync('bash', ['-c', step.run], {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          GH_REPO: 'JovieInc/Jovie',
          PR_NUMBER: '42',
        },
      });
      expect(done.stderr).toBe('');
      expect(done.status).toBe(0);
      expect(readFileSync(join(bin, 'calls'), 'utf8')).toMatch(
        /merge-queue-green-enroll\.yml .*pr_number=42 .*compounding_jump=true/
      );
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it('dequeues by pull request id, the only id GitHub takes', () => {
    const ids = [
      ...workflow('merge-queue-green-enroll.yml').matchAll(
        /dequeuePullRequest\(input:\{id:\$id\}\)[^`]*`,\s*\{ id: ([\w.]+) \}/g
      ),
    ].map(match => match[1]);
    expect(ids).toEqual(['pr.id', 'pr.id']);
  });
});

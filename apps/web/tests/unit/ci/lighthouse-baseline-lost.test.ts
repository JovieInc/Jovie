// A lost Lighthouse baseline (a fetch, LFS pull or base build that should
// have worked) is loud; an expected skip stays a notice. Neither fails the job.

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { readCiWorkflowShellSource } from '../../../../../scripts/lib/__tests__/ci-workflow-shell-source.mjs';
import { verdictLine } from '../../../scripts/lighthouse-relative-gate.mjs';
import type { LighthouseJob } from './lighthouse-launch-fixture';

const REPO_ROOT = resolve(process.cwd(), '../..');

describe('Lighthouse baseline loss', () => {
  const workflow = load(
    readCiWorkflowShellSource(resolve(REPO_ROOT, '.github/workflows/ci.yml'))
  ) as { jobs: Record<string, LighthouseJob> };

  it('dashboard: a lost baseline is loud, an expected skip stays a notice', () => {
    // 2026-11-29: every base build failed on LFS pointers, the gate fell back to
    // absolute FCP budgets with only a notice, and the queue failed for hours
    // on a cause no log named.
    const dir = mkdtempSync(join(tmpdir(), 'lighthouse-baseline-lost-'));
    const script = join(
      REPO_ROOT,
      '.github/scripts/lighthouse-build-baseline.sh'
    );
    const git = (cwd: string, ...args: string[]) => {
      const result = spawnSync(
        'git',
        ['-c', 'user.email=ci@example.com', '-c', 'user.name=ci', ...args],
        { cwd, encoding: 'utf8' }
      );
      expect(result.status, `git ${args.join(' ')}: ${result.stderr}`).toBe(0);
      return result.stdout.trim();
    };
    try {
      const origin = join(dir, 'origin');
      const bin = join(dir, 'bin');
      for (const path of [join(origin, 'apps/web'), bin]) {
        mkdirSync(path, { recursive: true });
      }
      git(origin, 'init', '-q', '-b', 'main');
      git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
      writeFileSync(join(origin, '.gitignore'), '.next/\nnode_modules/\n');
      writeFileSync(join(origin, 'apps/web/page.txt'), 'base\n');
      git(origin, 'add', '-A');
      git(origin, 'commit', '-q', '-m', 'base');
      const baseSha = git(origin, 'rev-parse', 'HEAD');
      writeFileSync(join(origin, 'apps/web/page.txt'), 'head\n');
      git(origin, 'commit', '-q', '-am', 'head');
      const headSha = git(origin, 'rev-parse', 'HEAD');
      // The base build fails.
      writeFileSync(join(bin, 'pnpm'), '#!/usr/bin/env bash\nexit 1\n');
      chmodSync(join(bin, 'pnpm'), 0o755);

      const attempt = (name: string, baseSha: string) => {
        const work = join(dir, name);
        const temp = join(dir, `${name}-temp`);
        mkdirSync(temp, { recursive: true });
        git(dir, 'clone', '-q', '--depth=1', `file://${origin}`, work);
        const output = join(temp, 'output');
        const summary = join(temp, 'summary');
        const env = {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          RUNNER_TEMP: temp,
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: summary,
          BASELINE_DIR: join(temp, 'baseline'),
          BASE_SHA: baseSha,
        };
        const build = spawnSync('bash', [script, 'build'], {
          cwd: work,
          env,
          encoding: 'utf8',
        });
        expect(build.status, build.stdout + build.stderr).toBe(0);
        const restore = spawnSync(
          'bash',
          [join(temp, 'lighthouse-build-baseline.sh'), 'restore'],
          { cwd: work, env, encoding: 'utf8' }
        );
        expect(restore.status, restore.stdout + restore.stderr).toBe(0);
        return {
          log: build.stdout,
          output: readFileSync(output, 'utf8'),
          summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '',
        };
      };

      const failed = attempt('failed', baseSha);
      expect(failed.output).toBe('built=false\nlost=the base build failed\n');
      expect(failed.log).toContain(
        '::error title=Lighthouse baseline lost::the base build failed.'
      );
      expect(failed.summary).toContain(
        '**Lighthouse baseline lost:** the base build failed.'
      );

      const expected = attempt('same', headSha);
      expect(expected.output).toBe('built=false\n');
      expect(expected.log).toContain(
        '::notice::Lighthouse baseline not built: head is the base commit.'
      );
      expect(expected.log).not.toContain('::error');
      expect(expected.summary).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    // The gate gets the reason, and a failed verdict leads with it.
    const job = workflow.jobs['ci-lighthouse-dashboard-pr'];
    const gate = job.steps.find(
      step => step.name === 'Run signed-in Lighthouse budgets'
    );
    expect(gate).toBeDefined();
    expect(gate?.env.LIGHTHOUSE_BASELINE_LOST).toBe(
      '${{ steps.lighthouse-baseline.outputs.lost }}'
    );
    expect(verdictLine(false, 'the base build failed')).toMatch(
      /^::error title=Lighthouse baseline lost::Lighthouse budgets failed without a baseline \(the base build failed\)\. .*not the budgets\.$/
    );
    expect(verdictLine(false, '')).toBe(
      '::error::Lighthouse budgets failed; the lines marked FAIL above name each miss.'
    );
    expect(verdictLine(true, 'the base build failed')).toBe(
      'Lighthouse budgets passed.'
    );
  });
});

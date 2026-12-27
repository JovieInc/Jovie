import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';

const workflow = /** @type {any} */ (
  load(
    readFileSync(
      fileURLToPath(
        new URL(
          '../../../.github/workflows/production-release.yml',
          import.meta.url
        )
      ),
      'utf8'
    )
  )
);
const steps = workflow.jobs['promote-production'].steps;
const at = id => steps.findIndex(step => step.id === id);
const gate = steps[at('signup-admission-gate')];
const STAGED = 'https://jovie-abc123-jovie.vercel.app';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

/** Runs the real step; `passesOn` is the try on which the check passes. */
function run({ passesOn = 1, url = STAGED, secret = 'secret' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'signup-gate-'));
  dirs.push(dir);
  const calls = join(dir, 'calls');
  const output = join(dir, 'output');
  writeFileSync(calls, '');
  writeFileSync(output, '');
  const stub = (name, body) => {
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  stub('sleep', 'exit 0');
  stub(
    'pnpm',
    `echo "$*" >> "${calls}"; [ "$(wc -l < "${calls}")" -ge ${passesOn} ]`
  );
  const result = spawnSync('bash', ['-c', gate.run], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_OUTPUT: output,
      PRODUCTION_DEPLOYMENT_URL_B64: Buffer.from(url).toString('base64'),
      PLAYWRIGHT_VERCEL_BYPASS_SECRET: secret,
    },
  });
  return {
    status: result.status,
    output: readFileSync(output, 'utf8'),
    calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean),
  };
}

describe('sign-up gate before the production switch', () => {
  it('runs on every release, after the build and before the switch', () => {
    expect(at('signup-admission-gate')).toBeGreaterThan(at('stage-production'));
    expect(at('signup-admission-gate')).toBeLessThan(at('promote'));
    expect(gate.if).not.toContain('full_runtime_proof');
    expect(gate['continue-on-error']).toBeUndefined();
    // A step that follows a failed one is skipped only without always().
    expect(steps[at('promote')].if).not.toMatch(/always\(\)|failure\(\)/);
    expect(
      workflow.jobs['promote-production'].outputs.failure_subtype
    ).toContain('steps.signup-admission-gate.outputs.failure_subtype');
  });

  it('lets a build through when its own sign-up check passes', () => {
    const result = run();
    expect(result.status).toBe(0);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]).toContain(`--base-url ${STAGED}`);
  });

  it('gives a slow first answer another try', () => {
    expect(run({ passesOn: 3 })).toMatchObject({ status: 0, output: '' });
  });

  it('stops the release when the new build would close sign-up', () => {
    const result = run({ passesOn: 99 });
    expect(result.status).toBe(1);
    expect(result.calls).toHaveLength(3);
    expect(result.output).toContain('failure_subtype=signup_admission_closed');
  });

  it('stops the release when it cannot read the staged build', () => {
    for (const bad of [{ secret: '' }, { url: 'https://evil.vercel.app' }]) {
      const result = run(bad);
      expect(result.status).toBe(1);
      expect(result.calls).toHaveLength(0);
    }
  });
});

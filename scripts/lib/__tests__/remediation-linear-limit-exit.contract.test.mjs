import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));

// Linear's own answer once the workspace has used up its hourly requests.
const LIMITED = `data:text/javascript,${encodeURIComponent(`
  globalThis.fetch = async () => new Response(JSON.stringify({ errors: [{
    message: 'Rate limit exceeded.',
    extensions: { type: 'ratelimited', code: 'RATELIMITED', statusCode: 429 },
  }] }), { status: 400, headers: {
    'x-ratelimit-requests-reset': String(Date.now() + 3_600_000),
  } });
`)}`;

function intake(env) {
  const dir = mkdtempSync(join(tmpdir(), 'linear-limit-'));
  try {
    return spawnSync(
      process.execPath,
      ['--import', LIMITED, 'scripts/remediation-signal-intake.mjs'],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          PATH: process.env.PATH,
          HOME: dir,
          JOVIE_API_STATE_DIR: join(dir, 'api-state'),
          LINEAR_API_KEY: 'lin_api_intercepted_fixture',
          REMEDIATION_MODE: 'monitor',
          REMEDIATION_FINGERPRINT: 'production-monitor-vercel-deploy',
          REMEDIATION_SOURCE: 'production-release.yml',
          REMEDIATION_RUN_URL:
            'https://github.com/JovieInc/Jovie/actions/runs/52134853539',
          ...env,
        },
      }
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('remediation intake while Linear is out of requests', () => {
  it('lets a release that switched stay green, and says what it deferred', () => {
    const run = intake({
      REMEDIATION_CONCLUSION: 'success',
      REMEDIATION_FAIL_OPEN: '1',
    });
    expect(run.stderr).toContain('Linear quota deferred');
    expect(run.status).toBe(0);
  });

  it('still defers with 75 for callers that did not ask to fail open', () => {
    expect(intake({ REMEDIATION_CONCLUSION: 'success' }).status).toBe(75);
  });

  it('still fails when a real failure could not be filed', () => {
    const run = intake({
      REMEDIATION_CONCLUSION: 'failure',
      REMEDIATION_FAIL_OPEN: '1',
    });
    expect(run.status).toBe(1);
  });

  it('is asked for by every filing job whose result the release waits for', () => {
    const { jobs } = /** @type {any} */ (
      load(
        readFileSync(
          join(root, '.github/workflows/production-release.yml'),
          'utf8'
        )
      )
    );
    const steps = jobs['remediation-vercel-deploy'].steps.filter(step =>
      step.run?.includes('remediation-signal-intake.mjs')
    );
    expect(steps).toHaveLength(1);
    expect(steps[0].env.REMEDIATION_FAIL_OPEN).toBe('1');
  });
});

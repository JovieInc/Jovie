import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';

// JOV-17604: pull requests, merge groups and non-main dispatches run candidate
// code. They must never hold a Turbo cache write token or the artifact signing
// key, because an HMAC key that verifies can also forge.
const ROOT = path.resolve(import.meta.dirname, '../../..');
const WORKFLOWS = path.join(ROOT, '.github/workflows');
const TRUSTED_ONLY_SECRETS = [
  'CF_TURBO_CACHE_RW_TOKEN',
  'CF_TURBO_SIGNATURE_KEY',
  'TURBO_TOKEN',
];
const CANDIDATE_EVENTS = ['pull_request', 'pull_request_target', 'merge_group'];
const temps = [];

afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function evaluate(value, github) {
  const match = /^\$\{\{([\s\S]*)\}\}$/.exec(String(value).trim());
  if (!match) return value;
  const js = match[1].replaceAll('==', '===').replaceAll('!===', '!==');
  const secrets = new Proxy({}, { get: (_, name) => `secret:${String(name)}` });
  return runInNewContext(js, { github, secrets });
}

/** @typedef {{ on?: unknown, true?: unknown, env: Record<string, string>, jobs: Record<string, { steps?: Array<{ run?: string, if?: string }> }> }} Workflow */

/** @param {Workflow} doc */
function triggers(doc) {
  const on = doc.on ?? doc.true;
  if (typeof on === 'string') return [on];
  return Array.isArray(on) ? on : Object.keys(on ?? {});
}

function workflows() {
  return readdirSync(WORKFLOWS)
    .filter(file => /\.ya?ml$/.test(file))
    .map(file => {
      const text = readFileSync(path.join(WORKFLOWS, file), 'utf8');
      return { file, text, doc: /** @type {Workflow} */ (load(text)) };
    });
}

describe('candidate credential isolation (JOV-17604)', () => {
  const ci = /** @type {Workflow} */ (
    load(readFileSync(path.join(WORKFLOWS, 'ci.yml'), 'utf8'))
  );
  const contexts = [
    {
      event_name: 'merge_group',
      ref: 'refs/heads/gh-readonly-queue/main/pr-1-abc',
    },
    { event_name: 'pull_request', ref: 'refs/pull/1/merge' },
    { event_name: 'workflow_dispatch', ref: 'refs/heads/feature' },
    { event_name: 'push', ref: 'refs/heads/feature' },
  ];

  it.each(contexts)(
    'gives $event_name on $ref read-only, unsigned cache access',
    github => {
      const env = Object.fromEntries(
        Object.entries(ci.env).map(([name, value]) => [
          name,
          evaluate(value, github),
        ])
      );
      expect(env.CF_TURBO_ROLE).toBe('ro');
      expect(env.CF_TURBO_TOKEN).toBe('secret:CF_TURBO_CACHE_RO_TOKEN');
      expect(env.CF_TURBO_SIGNATURE_KEY).toBeFalsy();
      expect(env.TURBO_TOKEN).toBeFalsy();
      expect(env.TURBO_TEAM).toBeFalsy();
      expect(env.TURBO_CACHE).toBe('local:rw');
    }
  );

  it.each(['push', 'workflow_dispatch'])(
    'keeps write and signing for trusted main %s',
    event_name => {
      const github = { event_name, ref: 'refs/heads/main' };
      expect(evaluate(ci.env.CF_TURBO_ROLE, github)).toBe('rw');
      expect(evaluate(ci.env.CF_TURBO_TOKEN, github)).toBe(
        'secret:CF_TURBO_CACHE_RW_TOKEN'
      );
      expect(evaluate(ci.env.CF_TURBO_SIGNATURE_KEY, github)).toBe(
        'secret:CF_TURBO_SIGNATURE_KEY'
      );
      expect(evaluate(ci.env.TURBO_TOKEN, github)).toBe('secret:TURBO_TOKEN');
    }
  );

  it('references trusted-only secrets nowhere else in candidate workflows', () => {
    const violations = [];
    for (const { file, text, doc } of workflows()) {
      if (!triggers(doc).some(trigger => CANDIDATE_EVENTS.includes(trigger)))
        continue;
      for (const secret of TRUSTED_ONLY_SECRETS) {
        const count = text.split(`secrets.${secret}`).length - 1;
        const allowed = file === 'ci.yml' ? 1 : 0;
        if (count !== allowed)
          violations.push(`${file}: secrets.${secret} x${count}`);
      }
    }
    expect(violations).toEqual([]);
    expect(JSON.stringify(ci.jobs)).not.toMatch(
      /secrets\.(CF_TURBO_CACHE_RW_TOKEN|CF_TURBO_SIGNATURE_KEY|TURBO_TOKEN)\b/
    );
  });

  it('publishes verified-result manifests only from trusted main pushes', () => {
    const steps = Object.values(ci.jobs).flatMap(job => job.steps ?? []);
    const publishers = steps.filter(step =>
      /verified-result-reuse\.mjs record/.test(step.run ?? '')
    );
    expect(publishers).toHaveLength(1);
    const condition = String(publishers[0].if).replace(/\s+/g, ' ');
    expect(condition).toContain("github.event_name == 'push'");
    expect(condition).toContain("github.ref == 'refs/heads/main'");
    expect(condition).not.toContain('merge_group');
  });

  describe('setup-node-pnpm trust check', () => {
    /** @type {{ runs: { steps: Array<{ name?: string, run?: string }> } }} */
    const action = /** @type {any} */ (
      load(
        readFileSync(
          path.join(ROOT, '.github/actions/setup-node-pnpm/action.yml'),
          'utf8'
        )
      )
    );
    const script = String(
      action.runs.steps.find(step => step.name === 'Select Turbo remote cache')
        ?.run
    );

    function run(env) {
      const dir = mkdtempSync(path.join(tmpdir(), 'turbo-trust-'));
      temps.push(dir);
      return spawnSync('bash', ['-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          GITHUB_ENV: path.join(dir, 'env'),
          RUNNER_TEMP: dir,
          ...env,
        },
      });
    }

    it('fails an untrusted run handed the signing key or rw role', () => {
      for (const extra of [
        { CF_TURBO_SIGNATURE_KEY: 'k', CF_TURBO_ROLE: 'ro' },
        { CF_TURBO_ROLE: 'rw' },
      ]) {
        const result = run({
          GITHUB_EVENT_NAME: 'merge_group',
          GITHUB_REF: 'refs/heads/gh-readonly-queue/main/pr-1-abc',
          ...extra,
        });
        expect(result.status).toBe(1);
        expect(result.stdout).toContain('Turbo cache trust boundary');
      }
    });

    it('lets read-only candidates and trusted main runs through', () => {
      expect(
        run({
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_REF: 'refs/pull/1/merge',
          CF_TURBO_ROLE: 'ro',
        }).status
      ).toBe(0);
      expect(
        run({
          GITHUB_EVENT_NAME: 'push',
          GITHUB_REF: 'refs/heads/main',
          CF_TURBO_ROLE: 'rw',
          CF_TURBO_SIGNATURE_KEY: 'k',
        }).status
      ).toBe(0);
    });
  });
});

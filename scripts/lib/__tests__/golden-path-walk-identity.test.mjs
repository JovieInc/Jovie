import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const sha = 'b'.repeat(40);
const deploymentId = 'dpl_fixture';

describe('Golden Path final staging identity', () => {
  it.each([
    ['exact', 'passed'],
    ['429', 'failed'],
    ['malformed', 'failed'],
    ['redirect', 'failed'],
    ['missing', 'failed'],
    ['wrong-id', 'failed'],
    ['production', 'failed'],
    ['moved', 'superseded'],
  ])('records %s as %s', (scenario, state) => {
    const dir = mkdtempSync(resolve(tmpdir(), 'walk-identity-'));
    try {
      const file = resolve(dir, 'result.json');
      const mock = resolve(dir, 'fetch.cjs');
      writeFileSync(
        mock,
        `
        const fs = require('node:fs');
        const reads = process.env.RUNNER_TEMP + '/reads';
        globalThis.fetch = async (url, options) => {
          if (process.env.PLAYWRIGHT_VERCEL_BYPASS_SECRET || process.env.VERCEL_AUTOMATION_BYPASS_SECRET) throw Error('unexpected credential');
          if (new URL(url).origin !== 'https://staging.jov.ie' || new Headers(options.headers).has('x-vercel-protection-bypass')) throw Error('unexpected request');
          switch (new URL(url).pathname) {
            case '/': return new Response('/_next/static/test.js');
            case '/_next/static/test.js': return new Response('pk_test_fixture');
            case '/api/stripe/pricing-options': return Response.json({ pricingOptions: [{priceId: 'price_fixture'}] });
            case '/api/health/build-info': break;
            default: throw Error('unexpected path');
          }
          fs.appendFileSync(reads, 'x');
          const build = {commitSha: process.env.WALK_EXPECTED_SHA, deploymentId: process.env.PROD_CERT_DEPLOYMENT_ID, environment: 'preview'};
          if (fs.statSync(reads).size === 3) {
            switch (process.env.SCENARIO) {
              case '429': return new Response('', {status: 429});
              case 'malformed': return new Response('{');
              case 'redirect': if (options.redirect === 'manual') return new Response('', {status: 302}); break;
              case 'missing': delete build.commitSha; break;
              case 'wrong-id': build.deploymentId = 'dpl_other'; break;
              case 'production': build.environment = 'production'; break;
              case 'moved': build.commitSha = 'a'.repeat(40); break;
            }
          }
          return Response.json(build);
        };
      `
      );
      const run = spawnSync(
        'bash',
        ['.github/scripts/run-staging-golden-path-walk.sh'],
        {
          cwd: root,
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            GITHUB_WORKSPACE: root,
            NODE_OPTIONS: `--require=${mock}`,
            RUNNER_TEMP: dir,
            WALK_STEPS: 'surface',
            WALK_RESULT_FILE: file,
            WALK_EXPECTED_SHA: sha,
            PROD_CERT_DEPLOYMENT_ID: deploymentId,
            STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY: 'price_fixture',
            PLAYWRIGHT_VERCEL_BYPASS_SECRET: 'fixture-only',
            SCENARIO: scenario,
          },
        }
      );
      const receipt = readFileSync(file, 'utf8');
      expect(run.stdout + run.stderr + receipt).not.toContain('fixture-only');
      expect(readFileSync(resolve(dir, 'reads'), 'utf8')).toBe('xxx');
      expect(JSON.parse(receipt)).toMatchObject({ state, steps: ['surface'] });
      expect(run.status).toBe(state === 'failed' ? 1 : 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

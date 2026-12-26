import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPERSEDED_PRO_PRICE_IDS } from '../../../apps/web/lib/stripe/price-id-mapping.ts';
import {
  auditComment,
  buildBypassAudit,
  decideGate,
  fetchLinearIssue,
  parseRepairTrailer,
  REPAIR_LABEL,
  repairTitle,
  WALK_SCHEMA,
} from '../golden-path-staging-gate.mjs';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

const walk = (state, extra = {}) => ({
  schema: WALK_SCHEMA,
  state,
  failingStep: '',
  expectedSha: SHA,
  observedSha: SHA,
  steps: [],
  ...extra,
});
const failedWalk = walk('failed', { failingStep: 'claim-checkout' });
const openIssue = (extra = {}) => ({
  id: 'uuid-1',
  identifier: 'JOV-16100',
  url: 'https://linear.app/jovie/issue/JOV-16100',
  state: { type: 'started', name: 'In Progress' },
  labels: [REPAIR_LABEL, 'remediation:golden-path-staging-walk'],
  ...extra,
});
const fixMessage =
  'fix(billing): restore webhook\n\nGolden-Path-Repair: JOV-16100';

describe('decideGate', () => {
  it('pass: the walk passed on exactly the candidate', () => {
    const result = decideGate({ sha: SHA, walk: walk('passed') });
    expect(result.decision).toBe('pass');
  });

  it('pass is not accepted when the walk observed another SHA', () => {
    const result = decideGate({
      sha: SHA,
      walk: walk('passed', { observedSha: OTHER }),
    });
    expect(result.decision).toBe('blocked');
    expect(result.reason).toBe('pass_not_bound_to_candidate');
  });

  it('fail without a trailer is blocked', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: 'feat: ship it\n\nNo trailer here',
    });
    expect(result).toMatchObject({
      decision: 'blocked',
      reason: 'no_trailer',
      failingStep: 'claim-checkout',
    });
  });

  it('fail with a valid trailer on an open labelled issue bypasses', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: fixMessage,
      repairIssue: openIssue(),
    });
    expect(result).toMatchObject({
      decision: 'bypass',
      repairIssue: 'JOV-16100',
      failingStep: 'claim-checkout',
    });
  });

  it('fail with a trailer naming a closed issue is blocked', () => {
    for (const type of ['completed', 'canceled']) {
      const result = decideGate({
        sha: SHA,
        walk: failedWalk,
        commitMessage: fixMessage,
        repairIssue: openIssue({ state: { type, name: 'Done' } }),
      });
      expect(result).toMatchObject({
        decision: 'blocked',
        reason: 'issue_closed',
      });
    }
  });

  it('fail with a trailer naming an issue without the repair label is blocked', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: fixMessage,
      repairIssue: openIssue({ labels: ['bug'] }),
    });
    expect(result).toMatchObject({
      decision: 'blocked',
      reason: 'issue_wrong_label',
    });
  });

  it('superseded is neutral and never needs a trailer', () => {
    const result = decideGate({
      sha: SHA,
      walk: walk('superseded', { observedSha: OTHER }),
    });
    expect(result.decision).toBe('superseded');
  });

  it('a missing or unknown walk result never passes', () => {
    expect(decideGate({ sha: SHA, walk: null }).decision).toBe('blocked');
    expect(decideGate({ sha: SHA, walk: walk('weird') }).decision).toBe(
      'blocked'
    );
  });

  it('an unknown trailer issue or a Linear outage blocks', () => {
    expect(
      decideGate({
        sha: SHA,
        walk: failedWalk,
        commitMessage: fixMessage,
        repairIssue: null,
      }).reason
    ).toBe('issue_not_found');
    expect(
      decideGate({
        sha: SHA,
        walk: failedWalk,
        commitMessage: fixMessage,
        issueLookupFailed: true,
      }).reason
    ).toBe('issue_lookup_failed');
  });

  it('the issue returned must be the one the trailer names', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: fixMessage,
      repairIssue: openIssue({ identifier: 'JOV-1' }),
    });
    expect(result.reason).toBe('issue_identifier_mismatch');
  });
});

describe('parseRepairTrailer', () => {
  it('reads the trailer block and tolerates a following Co-authored-by paragraph', () => {
    expect(
      parseRepairTrailer(
        'fix: x\n\nbody text\n\nGolden-Path-Repair: JOV-7\n\nCo-authored-by: A <a@example.com>'
      ).issue
    ).toBe('JOV-7');
  });

  it('ignores a trailer-looking line inside prose', () => {
    expect(
      parseRepairTrailer(
        'fix: x\n\nGolden-Path-Repair: JOV-7\nThis paragraph keeps going\n\nmore prose'
      ).issue
    ).toBeNull();
  });

  it('rejects malformed and conflicting trailers', () => {
    expect(parseRepairTrailer('fix\n\nGolden-Path-Repair: soon').reason).toBe(
      'malformed_trailer'
    );
    expect(
      parseRepairTrailer(
        'fix\n\nGolden-Path-Repair: JOV-1\nGolden-Path-Repair: JOV-2'
      ).reason
    ).toBe('conflicting_trailers');
    expect(parseRepairTrailer('Golden-Path-Repair: JOV-1').issue).toBeNull();
    expect(parseRepairTrailer(undefined).reason).toBe('no_trailer');
  });
});

describe('audit and repair issue helpers', () => {
  it('builds an audit record and comment naming the exact facts', () => {
    const audit = buildBypassAudit({
      sha: SHA,
      repairIssue: 'JOV-16100',
      failingStep: 'claim-checkout',
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      actor: 'github-actions[bot]',
      commitAuthor: 'agent',
      now: new Date('2026-11-28T00:00:00Z'),
    });
    expect(audit).toMatchObject({
      sha: SHA,
      repairIssue: 'JOV-16100',
      failingStep: 'claim-checkout',
      actor: 'github-actions[bot]',
      commitAuthor: 'agent',
    });
    const comment = auditComment(audit);
    for (const fact of [SHA, 'JOV-16100', 'claim-checkout', 'actions/runs/1'])
      expect(comment).toContain(fact);
  });

  it('titles name the failing step and the SHA', () => {
    const title = repairTitle({ failingStep: 'claim-checkout', sha: SHA });
    expect(title).toContain('claim-checkout');
    expect(title).toContain(SHA.slice(0, 10));
    expect(title).toContain('golden-path-staging-walk');
  });
});

describe('fetchLinearIssue', () => {
  it('maps state and label names', async () => {
    const graphql = async () => ({
      ok: true,
      data: {
        issue: {
          id: 'u',
          identifier: 'JOV-1',
          url: 'https://linear.app/x',
          state: { type: 'started', name: 'In Progress' },
          labels: { nodes: [{ name: REPAIR_LABEL }] },
        },
      },
    });
    const result = await fetchLinearIssue({
      identifier: 'JOV-1',
      request: graphql,
      apiKey: 'k',
    });
    expect(result.issue.labels).toEqual([REPAIR_LABEL]);
  });

  it('treats an unknown identifier as not found and a transport error as an outage', async () => {
    const notFound = await fetchLinearIssue({
      identifier: 'JOV-9',
      apiKey: 'k',
      request: async () => ({
        ok: false,
        reason: 'golden_path_issue_lookup_graphql_error',
        body: [{ message: 'Entity not found: Issue' }],
      }),
    });
    expect(notFound).toEqual({ ok: true, issue: null });
    const outage = await fetchLinearIssue({
      identifier: 'JOV-9',
      apiKey: 'k',
      request: async () => ({
        ok: false,
        reason: 'golden_path_issue_lookup_transport',
      }),
    });
    expect(outage.ok).toBe(false);
  });
});

const root = resolve(import.meta.dirname, '../../..');
const sha = 'b'.repeat(40);
const deploymentId = 'dpl_fixture';

/** Run the real walk's surface step against a stubbed staging. */
function walkSurface({
  scenario = 'exact',
  configured = 'price_fixture',
  offered = configured,
} = {}) {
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
          case '/api/stripe/pricing-options': return Response.json({ pricingOptions: [{priceId: process.env.OFFERED_PRICE}] });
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
          STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY: configured,
          OFFERED_PRICE: offered,
          PLAYWRIGHT_VERCEL_BYPASS_SECRET: 'fixture-only',
          SCENARIO: scenario,
        },
      }
    );
    return {
      status: run.status,
      output: run.stdout + run.stderr,
      receipt: readFileSync(file, 'utf8'),
      reads: readFileSync(resolve(dir, 'reads'), 'utf8'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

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
    const { status, output, receipt, reads } = walkSurface({ scenario });
    expect(output + receipt).not.toContain('fixture-only');
    expect(reads).toBe('xxx');
    expect(JSON.parse(receipt)).toMatchObject({ state, steps: ['surface'] });
    expect(status).toBe(state === 'failed' ? 1 : 0);
  });

  // The secret outlives a price change: every build after one was refused.
  it.each(Object.entries(SUPERSEDED_PRO_PRICE_IDS))(
    'follows retired price %s to its successor and refuses the old offer',
    (retired, current) => {
      const now = walkSurface({ configured: retired, offered: current });
      expect(JSON.parse(now.receipt).state).toBe('passed');
      const stale = walkSurface({ configured: retired, offered: retired });
      expect(stale.output).toContain('missing configured Stripe TEST price');
      expect(JSON.parse(stale.receipt)).toMatchObject({
        state: 'failed',
        failingStep: 'surface',
      });
    }
  );
});

// ci-lane: script-contract-vitest group=golden-path-cert-reuse
/**
 * Golden Path certification is truthful: a cert changes only when the code,
 * the checker or the design reference changes, and a green run never claims a
 * certification it did not do.
 *
 * 1. A run whose resolved release production no longer serves is
 *    skipped-superseded: the cert job is skipped (never green), and prod-cert
 *    posts nothing when production moves during the run.
 * 2. The committed Pen design is part of the checker, so a design change
 *    invalidates carried certifications.
 * 3. A step already certified on the served SHA is re-judged when the checker
 *    changed since the run that judged it.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as cli from '../../golden-path-cert-reuse.mjs';
import * as reuse from '../golden-path-cert-reuse.mjs';
import { decideCarry, producerFiles } from '../golden-path-cert-reuse.mjs';
import { producerScope } from '../golden-path-step-scope.mjs';
import { SURFACE_IDS } from '../prod-cert.mjs';
import * as carry from '../prod-cert-carry.mjs';
import { caseChecks } from './fixtures/prod-cert-fakes.mjs';

const ROOT = resolve(import.meta.dirname, '../../..');
const SERVED = 'a'.repeat(40);
const PROMOTED = 'b'.repeat(40);
const REPO = 'JovieInc/Jovie';
const runUrl = id => `https://github.com/${REPO}/actions/runs/${id}`;
const pass = (sha, id = 7) => ({
  sha,
  endedAt: '2026-11-27T00:00:00.000Z',
  runUrl: runUrl(id),
});
const ledgerOn = sha => ({
  servedSha: sha,
  surfaces: Object.fromEntries(
    SURFACE_IDS.map(id => [
      id,
      {
        lastPassed: {
          ...pass(sha),
          deploymentId: 'dpl_1',
          checks: caseChecks(id, sha),
        },
      },
    ])
  ),
});
const HEAD = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: ROOT,
  encoding: 'utf8',
}).stdout.trim();

const workflow = /** @type {any} */ (
  load(
    readFileSync(
      resolve(ROOT, '.github/workflows/postdeploy-probes.yml'),
      'utf8'
    )
  )
);
const jobs = workflow.jobs;

describe('1. a superseded run is skipped-superseded, never green', () => {
  it('names a resolved release production no longer serves', () => {
    expect(carry.supersession(PROMOTED, { sha: SERVED })).toEqual({
      expectedSha: PROMOTED,
      servedSha: SERVED,
    });
    expect(carry.supersession(SERVED, { sha: SERVED })).toBeNull();
    expect(carry.supersession(null, { sha: SERVED })).toBeNull();
  });

  it('checks the build jov.ie serves before the cert job is admitted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gp-served-'));
    try {
      const out = join(dir, 'out');
      const summary = join(dir, 'summary');
      writeFileSync(out, '');
      writeFileSync(summary, '');
      const fetchImpl = vi.fn(async (/** @type {any} */ _url) =>
        Response.json({ commitSha: SERVED, deploymentId: 'dpl_new' })
      );
      const served = await import('../../golden-path-served-check.mjs');
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = await served.main(
        ['--expected-sha', PROMOTED, '--github-output', out],
        { GITHUB_STEP_SUMMARY: summary },
        fetchImpl
      );
      log.mockRestore();
      expect(code).toBe(0);
      expect(String(fetchImpl.mock.calls[0][0])).toBe(
        'https://jov.ie/api/health/build-info'
      );
      expect(readFileSync(out, 'utf8')).toContain('superseded=true');
      expect(readFileSync(summary, 'utf8')).toContain('skipped-superseded');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips the cert job when the served-release check finds production moved on', () => {
    const check = jobs['golden-path-served'];
    expect(check?.needs).toEqual([
      'resolve-target',
      'auth-smoke',
      'preview-certification',
      'preview-certification-controls',
    ]);
    expect(check.outputs.superseded).toBe(
      '${{ steps.served.outputs.superseded }}'
    );
    const run = check.steps.find(s => s.id === 'served');
    expect(run.env.EXPECTED_COMMIT_SHA).toBe(
      '${{ needs.resolve-target.outputs.commit_sha }}'
    );
    expect(run.run).toContain('scripts/golden-path-served-check.mjs');
    const cert = jobs['golden-path-cert'];
    expect(cert.needs).toContain('golden-path-served');
    expect(cert.if).toContain(
      "needs.golden-path-served.outputs.superseded != 'true'"
    );
    // The check runs whenever the cert job would.
    expect(cert.if).toContain(check.if.replace(/^\$\{\{ | \}\}$/gu, ''));
  });

  it('fails the certify step (never green) when production moves during the run', () => {
    const certify = jobs['golden-path-cert'].steps.find(
      s => s.id === 'certify'
    );
    const temp = mkdtempSync(join(tmpdir(), 'gp-certify-'));
    const summary = join(temp, 'summary.md');
    writeFileSync(summary, '');
    const result = spawnSync(
      'bash',
      ['-e', '-c', `node() { return 3; }\n${certify.run}`],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: temp,
          GITHUB_STEP_SUMMARY: summary,
        },
      }
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      '::error title=Golden path skipped-superseded::'
    );
    expect(readFileSync(summary, 'utf8')).toContain('skipped-superseded');
    rmSync(temp, { recursive: true, force: true });
  });

  it('prod-cert posts nothing and exits 3 when production serves another build', async () => {
    const posts = [];
    const server = createServer((req, res) => {
      if (req.method === 'POST') {
        posts.push(req.url);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ commitSha: SERVED, deploymentId: 'dpl_new' }));
    });
    await new Promise(done =>
      server.listen(0, '127.0.0.1', () => done(undefined))
    );
    const { port } = /** @type {any} */ (server.address());
    const dir = mkdtempSync(join(tmpdir(), 'gp-prod-cert-'));
    try {
      const out = join(dir, 'receipts.json');
      const child = spawn(
        process.execPath,
        [
          join(ROOT, 'scripts/prod-cert.mjs'),
          '--origin',
          `http://127.0.0.1:${port}`,
          '--out',
          out,
          '--post',
        ],
        {
          cwd: ROOT,
          env: {
            PATH: process.env.PATH,
            CRON_SECRET: 'test-only',
            EXPECTED_COMMIT_SHA: PROMOTED,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
      let stdout = '';
      child.stdout.on('data', chunk => {
        stdout += chunk;
      });
      const code = await new Promise(done => child.on('close', done));
      expect(code).toBe(3);
      expect(posts).toEqual([]);
      expect(stdout).toContain('skipped-superseded');
      const written = JSON.parse(readFileSync(out, 'utf8'));
      expect(written.superseded).toEqual({
        expectedSha: PROMOTED,
        servedSha: SERVED,
      });
      expect(written.receipts).toEqual([]);
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('2. the committed Pen design is part of the checker', () => {
  it('a Pen workspace or accepted-draft change is a producer change', () => {
    const files = new Set(producerFiles(ROOT));
    expect(files).toContain('docs/design-system/pen-workspace/README.md');
    expect(producerScope(ROOT)).toContain(
      'docs/design-system/pen-workspace/README.md'
    );
    for (const path of [
      'docs/design-system/pen-workspace/Jovie Design Studio — canonical.lib.pen',
      'docs/design-system/pen-workspace/hero-studies/shader.glsl',
      'docs/design-system/pen-accepted/homepage.json',
    ])
      expect(reuse.isProducerPath(path, files), path).toBe(true);
    // A deleted design file is not in the checkout but still counts.
    expect(
      reuse.isProducerPath(
        'docs/design-system/pen-workspace/gone.pen',
        new Set()
      )
    ).toBe(true);
    expect(reuse.isProducerPath('docs/design-system/other.md', files)).toBe(
      false
    );
  });
});

describe('3. a checker change re-certifies steps already certified on the served SHA', () => {
  const decide = checker =>
    decideCarry({
      servedSha: SERVED,
      ledger: ledgerOn(SERVED),
      touched: () => ({ all: false, steps: [] }),
      checker,
      nowMs: Date.parse('2026-11-28T00:00:00.000Z'),
    });

  it('re-certifies when the checker changed since the run that judged the pass', () => {
    const seen = [];
    const plan = decide(from => {
      seen.push(from.runUrl);
      return {
        all: true,
        steps: [],
        reason:
          'certification code changed since run 7 (scripts/prod-cert.mjs)',
      };
    });
    expect(seen).toEqual([runUrl(7)]);
    expect(plan.current).toEqual([]);
    expect(plan.recertify).toEqual(
      SURFACE_IDS.map(surface => ({
        surface,
        why: 'certification code changed since run 7 (scripts/prod-cert.mjs)',
      }))
    );
  });

  it('keeps a step current when the checker is unchanged since its run', () => {
    expect(decide(() => ({ all: false, steps: [] })).current).toEqual([
      ...SURFACE_IDS,
    ]);
  });

  it('fails toward certifying when the checker of a pass cannot be told', () => {
    const plan = decide(() => {
      throw new Error('run lookup failed');
    });
    expect(plan.recertify.map(r => r.surface)).toEqual([...SURFACE_IDS]);
    expect(plan.recertify[0].why).toContain('run lookup failed');
  });

  it('resolves the checker commit of each run that judged a pass', async () => {
    /** @type {string[][]} */
    const calls = [];
    const run = async (/** @type {readonly string[]} */ args) => {
      calls.push([...args]);
      return args[1].endsWith('/actions/runs/7')
        ? { code: 0, stdout: JSON.stringify({ id: 7, head_sha: HEAD }) }
        : { code: 1, stdout: '' };
    };
    const ledger = ledgerOn(SERVED);
    ledger.surfaces.chat.lastPassed = {
      ...ledger.surfaces.chat.lastPassed,
      ...pass(SERVED, 8),
    };
    ledger.surfaces.claim.lastPassed = {
      ...ledger.surfaces.claim.lastPassed,
      runUrl: 'https://github.com/someone/else/actions/runs/9',
    };
    const runs = await cli.resolveCheckers({ ledger, repository: REPO, run });
    expect(runs).toEqual({ [runUrl(7)]: HEAD });
    expect(calls).toEqual([
      ['api', `repos/${REPO}/actions/runs/7`],
      ['api', `repos/${REPO}/actions/runs/8`],
    ]);
  });

  it('judges a pass by the producer diff from its run checker to this checkout', () => {
    const checker = cli.gitChecker({
      root: ROOT,
      head: HEAD,
      runs: { [runUrl(7)]: HEAD },
    });
    expect(checker(pass(SERVED, 7)).all).toBe(false);
    const unknown = checker(pass(SERVED, 9));
    expect(unknown.all).toBe(true);
    expect(unknown.reason).toContain('checker');
  });

  it('wires the checker lookup into the resolver', () => {
    const run = jobs['resolve-target'].steps.find(
      s => s.id === 'cert-carry'
    ).run;
    expect(run).toContain('golden-path-cert-reuse.mjs checkers');
    expect(run).toContain('--checkers "$checkers"');
  });
});

afterEach(() => vi.restoreAllMocks());

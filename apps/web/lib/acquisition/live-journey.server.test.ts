// @vitest-environment node
import JSZip from 'jszip';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  CONE_WORKFLOWS,
  defaultAcquisitionEligibilityDeps,
  readCachedAcquisitionEligibility,
} from './eligibility.server';

const mock = vi.hoisted(() => ({
  sha: 'a'.repeat(40),
  fetch: vi.fn(),
  get: vi.fn(),
}));
vi.mock('@/lib/observability/build-info', () => ({
  resolveCommitSha: () => mock.sha,
}));
vi.mock('@/lib/github/hud-token.server', () => ({
  resolveHudGithubToken: async () => 'fixture',
}));
vi.mock('@/lib/http/server-fetch', () => ({ serverFetch: mock.fetch }));
vi.mock('@/lib/env-server', () => ({
  env: { HUD_GITHUB_OWNER: 'JovieInc', HUD_GITHUB_REPO: 'Jovie' },
}));
vi.mock('@/lib/redis', () => ({ getRedis: () => ({ get: mock.get }) }));
vi.mock('@/lib/admin/founder-funnel', () => ({
  getFounderFunnelData: vi.fn(),
}));
vi.mock('@/lib/admin/ops-queries', () => ({
  getPublicProfileCanaryStatus: vi.fn(),
  getAuthSignupOnboardingCanaryStatus: vi.fn(),
}));
vi.mock('@/lib/canaries/m2-revenue-path', () => ({
  runM2RevenuePathCanary: vi.fn(),
}));
const a = 'a'.repeat(40),
  b = 'b'.repeat(40);
const read = () =>
  defaultAcquisitionEligibilityDeps.readWorkflowRun(CONE_WORKFLOWS.goldenPath);
const at = '2026-10-04T10:00:00Z';
beforeEach(() => {
  mock.sha = a;
  mock.fetch.mockReset();
  mock.get.mockReset();
});
async function fixture(
  sha: string,
  failed = false,
  proof = sha,
  renewing = false,
  liveProbeFailed = false
) {
  const run = {
    id: 9,
    head_sha: sha,
    event: 'push',
    created_at: '2026-09-20T00:00:00Z',
    status: renewing ? 'in_progress' : 'completed',
    run_attempt: renewing ? 3 : 2,
    conclusion: failed || liveProbeFailed ? 'failure' : 'success',
  };
  const zip = new JSZip();
  for (const journey of ['auth', 'billing'])
    zip.file(
      'journey-evidence-' + journey + '.json',
      JSON.stringify({
        journey,
        schema: 'jovie.journey-evidence/v1',
        source: 'playwright-run',
        runId: '9',
        runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/9',
        candidateSha: proof,
        conclusion: 'success',
        tests: { failed: 0, total: 1, passed: 1, skipped: 0 },
        providers: [
          { name: 'stripe', mode: 'test' },
          { name: 'auth', mode: 'real' },
        ],
        completedAt: at,
      })
    );
  const bytes = await zip.generateAsync({ type: 'arraybuffer' });
  mock.fetch.mockImplementation(async (url: string) => {
    if (url.includes('/runs?'))
      return Response.json({
        workflow_runs: [
          {
            ...run,
            id: 10,
            head_sha: sha === a ? b : a,
            conclusion: 'failure',
          },
          run,
        ],
      });
    if (url.includes('/jobs?'))
      return Response.json({
        jobs: [
          {
            name: 'Live artist-site certificate',
            run_id: 9,
            run_attempt: 2,
            conclusion: liveProbeFailed ? 'failure' : 'success',
          },
          {
            name: 'Golden Path (manual)',
            run_id: 9,
            run_attempt: 2,
            started_at: '2026-10-04T09:50:00Z',
            completed_at: '2026-10-04T10:02:00Z',
            conclusion: failed || url.includes('/10/') ? 'failure' : 'success',
          },
        ],
      });
    if (url.endsWith('/zip')) return new Response(bytes);
    return Response.json({
      artifacts: [
        {
          id: 47,
          name: 'journey-evidence-' + sha,
          expired: false,
          workflow_run: { head_sha: sha, id: 9 },
        },
      ],
    });
  });
}
it('ignores a failing non-live push and dates a renewed proof by execution', async () => {
  await fixture(a);
  expect(await read()).toMatchObject({
    run: { headSha: a, conclusion: 'success', createdAt: at },
  });
  expect(mock.fetch.mock.calls[0][0]).toContain('head_sha=' + a);
});
it('admits the served price change when only the live certificate failed before promotion', async () => {
  await fixture(a, false, a, false, true);
  expect(await read()).toMatchObject({
    run: { headSha: a, conclusion: 'success', createdAt: at },
  });
  await fixture(a, false, b, false, true);
  expect(await read()).toEqual({ status: 'observed', run: null });
});
it('rejects missing, failed and mismatched proof for the live build', async () => {
  mock.fetch.mockResolvedValueOnce(Response.json({ workflow_runs: [] }));
  expect(await read()).toEqual({ status: 'observed', run: null });
  await fixture(a, true);
  expect(await read()).toMatchObject({
    run: { headSha: a, conclusion: 'failure' },
  });
  await fixture(a, false, b);
  expect(await read()).not.toMatchObject({ run: { conclusion: 'success' } });
});
it('follows deployment and rollback for both cache and proof', async () => {
  for (const sha of [a, b, a]) {
    mock.sha = sha;
    await fixture(sha);
    await readCachedAcquisitionEligibility();
    expect(mock.get).toHaveBeenLastCalledWith(
      'acquisition:eligibility:v2:' + sha
    );
    expect(await read()).toMatchObject({
      run: { headSha: sha, conclusion: 'success' },
    });
  }
});
it('does not replace production M2 with a successful staging-only dispatch', async () => {
  mock.fetch
    .mockResolvedValueOnce(
      Response.json({
        workflow_runs: [
          {
            event: 'workflow_dispatch',
            id: 4,
            created_at: at,
            conclusion: 'success',
          },
          { event: 'schedule', created_at: at, conclusion: 'failure' },
        ],
      })
    )
    .mockResolvedValueOnce(
      Response.json({
        jobs: [
          {
            steps: [
              {
                name: 'Canonical artist profile certificate',
                conclusion: 'skipped',
              },
            ],
          },
        ],
      })
    );
  expect(
    await defaultAcquisitionEligibilityDeps.readWorkflowRun(
      CONE_WORKFLOWS.revenuePath
    )
  ).toMatchObject({ run: { conclusion: 'failure' } });
});

it('keeps the last completed attempt during renewal and rejects missing artifacts', async () => {
  await fixture(a, false, a, true);
  expect(await read()).toMatchObject({
    run: { conclusion: 'success', createdAt: at },
  });
  expect(mock.fetch.mock.calls[1][0]).toContain('/attempts/2/');
  const original = mock.fetch.getMockImplementation()!;
  mock.fetch.mockImplementation((url: string) =>
    url.includes('/artifacts?')
      ? Response.json({ artifacts: [] })
      : original(url)
  );
  expect(await read()).toEqual({ status: 'observed', run: null });
});

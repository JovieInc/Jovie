import { describe, expect, it } from 'vitest';
import { collectCertificationSteps } from '../prod-cert-preview-tracks.mjs';
import { resolveStagingCheckoutEvidence } from '../staging-checkout-evidence.mjs';

const repository = 'JovieInc/Jovie';
const target = {
  appSha: 'a'.repeat(40),
  deploymentId: 'dpl_staged123',
  origin: 'https://jovie-exact123-jovie.vercel.app',
};
const harnessSha = 'c'.repeat(40);

function fixture(runIds = [20]) {
  const runs = new Map();
  const receipts = new Map();
  const artifacts = { paid: [], controls: [] };
  for (const runId of runIds) {
    runs.set(runId, {
      id: runId,
      path: '.github/workflows/staging-checkout-certification.yml',
      event: 'workflow_run',
      head_branch: 'main',
      head_sha: harnessSha,
      status: 'completed',
      conclusion: 'success',
      repository: { full_name: repository },
      head_repository: { full_name: repository },
    });
    for (const [index, track] of ['paid', 'controls'].entries()) {
      const id = runId * 10 + index;
      artifacts[track].push({
        id,
        name: `staging-checkout-evidence-${target.appSha}-${track}`,
        expired: false,
        workflow_run: { id: runId },
      });
      receipts.set(id, {
        schema: 'jovie.staging-checkout-evidence/v1',
        ...target,
        harnessSha,
        track,
        runId: String(runId),
        producerIntegrity: 'success',
      });
    }
  }
  return {
    runs,
    receipts,
    artifacts,
    resolve: () =>
      resolveStagingCheckoutEvidence({
        repository,
        target,
        api: route => {
          const run = /\/actions\/runs\/(\d+)$/.exec(route);
          if (run) return runs.get(Number(run[1]));
          const track =
            /name=staging-checkout-evidence-[a-f0-9]{40}-(\w+)&/.exec(
              route
            )?.[1];
          return {
            total_count: artifacts[track].length,
            artifacts: artifacts[track],
          };
        },
        readArtifact: id => receipts.get(id),
      }),
  };
}

describe('staging Checkout evidence for the promoted build', () => {
  it('reuses the newest completed run for the exact build', () => {
    expect(fixture([20, 30]).resolve()).toEqual({
      runId: '30',
      harnessSha,
      statuses: { paid: 'success', controls: 'success' },
    });
  });

  it('returns nothing when staging recorded no evidence', () => {
    expect(fixture([]).resolve()).toBeNull();
  });

  it.each([
    { deploymentId: 'dpl_other' },
    { origin: 'https://jovie-other-jovie.vercel.app' },
  ])('ignores another deployment of the same SHA: %j', changed => {
    const f = fixture([20, 30]);
    for (const id of [300, 301]) Object.assign(f.receipts.get(id), changed);
    expect(f.resolve()?.runId).toBe('20');
    for (const id of [200, 201]) Object.assign(f.receipts.get(id), changed);
    expect(f.resolve()).toBeNull();
  });

  it('does not read a run that is still recording or an expired artifact', () => {
    const f = fixture([20, 30]);
    f.runs.get(30).status = 'in_progress';
    expect(f.resolve()?.runId).toBe('20');
    for (const track of ['paid', 'controls'])
      for (const artifact of f.artifacts[track]) artifact.expired = true;
    expect(f.resolve()).toBeNull();
  });

  it('keeps an interrupted track’s status instead of upgrading it', () => {
    const f = fixture();
    f.receipts.get(201).producerIntegrity = 'cancelled';
    expect(f.resolve()?.statuses).toEqual({
      paid: 'success',
      controls: 'cancelled',
    });
  });

  it.each([
    { path: '.github/workflows/other.yml' },
    { event: 'pull_request' },
    { head_branch: 'feature' },
    { head_sha: 'd'.repeat(40) },
    { head_repository: { full_name: 'attacker/Jovie' } },
  ])('rejects evidence from an untrusted producer: %j', changed => {
    const f = fixture();
    Object.assign(f.runs.get(20), changed);
    expect(f.resolve).toThrow('identity mismatch');
  });

  it.each([
    { appSha: 'b'.repeat(40) },
    { track: 'controls' },
    { runId: '19' },
    { producerIntegrity: 'passed' },
  ])('rejects a receipt that does not match its artifact: %j', changed => {
    const f = fixture();
    Object.assign(f.receipts.get(200), changed);
    expect(f.resolve).toThrow('identity mismatch');
  });

  it('accepts recorded steps only from the harness that sealed them', () => {
    const step = {
      surface: 'claim',
      id: 'claimed-profile-owned',
      status: 'passed',
      evidence: { environment: 'preview', ...target, harnessSha },
    };
    const collect = harness =>
      collectCertificationSteps(
        { production: [], paid: [step], controls: [] },
        {
          PROD_CERT_PINNED_PREVIEW_DEPLOYMENT_ID: target.deploymentId,
          PROD_CERT_PINNED_PREVIEW_ORIGIN: target.origin,
          PROD_CERT_PREVIEW_JOB_STATUS: 'success',
          PROD_CERT_PREVIEW_HARNESS_SHA: harness,
          GITHUB_SHA: 'e'.repeat(40),
        }
      )[0].status;
    expect(collect(harnessSha)).toBe('passed');
    expect(collect('e'.repeat(40))).toBe('blocked');
  });
});

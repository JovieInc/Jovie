import { appendFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  proveAnonymousTranscriptReadback,
  proveClaimReset,
} from '../e2e/helpers/golden-path-cone';
import { certStep, certStepBlocked } from '../e2e/utils/prod-cert-steps';

vi.mock('node:fs', () => ({ appendFileSync: vi.fn() }));
vi.mock('@neondatabase/serverless', () => ({ neon: vi.fn() }));

describe('certification browser evidence provenance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // appendFileSync is mocked; this is an identifier, never an on-disk file.
    vi.stubEnv('PROD_CERT_STEPS_FILE', 'mocked-cert-steps.jsonl');
    vi.stubEnv('EXPECTED_VERCEL_ENVIRONMENT', 'preview');
    vi.stubEnv('EXPECTED_COMMIT_SHA', 'a'.repeat(40));
    vi.stubEnv('PROD_CERT_HARNESS_SHA', 'b'.repeat(40));
    vi.stubEnv('PROD_CERT_DEPLOYMENT_ID', 'dpl_preview');
    vi.stubEnv(
      'EXPECTED_VERCEL_DEPLOYMENT_ORIGIN',
      'https://preview-example.vercel.app'
    );
  });
  afterEach(() => vi.unstubAllEnvs());
  const row = () =>
    JSON.parse(String(vi.mocked(appendFileSync).mock.calls.at(-1)?.[1]));

  it('writes the actual Preview deployment and independently checked-out harness', async () => {
    await certStep(
      'claim',
      'cone-claim-intent-survives-auth',
      async () => 'owned'
    );
    expect(row()).toMatchObject({
      status: 'passed',
      evidence: {
        environment: 'preview',
        appSha: 'a'.repeat(40),
        harnessSha: 'b'.repeat(40),
        deploymentId: 'dpl_preview',
        origin: 'https://preview-example.vercel.app',
      },
    });
  });

  it('records absent identity as absent and preserves an explicit provider blocker', () => {
    vi.stubEnv('PROD_CERT_HARNESS_SHA', '');
    certStepBlocked(
      'checkout',
      'cone-checkout-success-truthful',
      'original checkout is still open',
      'provider'
    );
    expect(row()).toMatchObject({
      status: 'blocked',
      failureClass: 'provider',
      evidence: null,
    });
  });

  it('does not misclassify an unrecognized thrown harness error as a product failure', async () => {
    await expect(
      certStep('checkout', 'checkout-entry-renders', async () => {
        throw new Error('worker disconnected');
      })
    ).rejects.toThrow('worker disconnected');
    expect(row()).toMatchObject({ status: 'failed', failureClass: 'unknown' });
  });

  it('blocks claim reset when the journey stops before reaching a fixture identity', async () => {
    await proveClaimReset('unused-database-url', []);

    expect(neon).not.toHaveBeenCalled();
    expect(appendFileSync).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({
      surface: 'claim',
      id: 'claim-journey-reset-readback',
      status: 'blocked',
      failureClass: 'evidence',
    });
  });

  it('records the missing transcript as the onboarding failure', async () => {
    const query = vi.fn().mockResolvedValue([]);
    const sql = query as unknown as ReturnType<typeof neon<false, false>>;

    await expect(
      proveAnonymousTranscriptReadback(sql, 'client-message')
    ).rejects.toThrow(
      'Anonymous chat user message was not persisted exactly once'
    );

    expect(query).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({
      surface: 'onboarding',
      id: 'onboarding-anonymous-transcript-readback',
      status: 'failed',
      failureClass: 'unknown',
    });
  });
});

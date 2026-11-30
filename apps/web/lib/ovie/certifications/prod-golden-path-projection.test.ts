import { describe, expect, it } from 'vitest';
import {
  caseChecks,
  T,
} from '../../../../../scripts/lib/__tests__/fixtures/prod-cert-fakes.mjs';
import {
  PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
  type ProdGoldenPathReceipt,
} from './prod-golden-path-ledger';
import { runtimeState, summarize } from './prod-golden-path-projection';

const sha = 'a'.repeat(40);
const receipt: ProdGoldenPathReceipt = {
  schema: PROD_GOLDEN_PATH_RECEIPT_SCHEMA,
  surface: 'claim',
  status: 'passed',
  sha,
  deploymentId: 'dpl_1',
  startedAt: T,
  endedAt: T,
  runUrl: null,
  screenIds: ['web.claim'],
  checks: caseChecks('claim'),
  identity: 'new-user',
  blocker: null,
  issueUrl: null,
  observations: [],
};

describe('release proof readback', () => {
  it('names the actual environments instead of calling isolated Preview checks production', () => {
    expect(summarize(receipt, 'certified', sha)).toContain(
      'production, preview'
    );
    expect(summarize(receipt, 'certified', sha)).not.toContain(
      'production checks'
    );
  });

  it('keeps a legacy pass without check identity unverified on the same release', () => {
    const latest = { ...receipt, checks: [] };
    const state = runtimeState(
      { latest, lastPassedSha: sha, history: [] },
      sha
    );
    expect(state).toBe('unverified');
    expect(summarize(latest, state, sha)).toContain(
      'identity or case proof is missing'
    );
  });
});

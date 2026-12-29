import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  evaluateAutoStartGates,
  loadGateRecords,
  loopVersionSha256FromEntry,
  validateGateRecords,
  validateLoopContract,
} from '../growth-loop-contract.mjs';
import { loadLoops } from '../growth-registry.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const loops = loadLoops(repoRoot);
const gateRecords = loadGateRecords(repoRoot);

describe('growth loop contract and review gates', () => {
  it('committed gate-records file has schema header only', () => {
    expect(validateGateRecords(gateRecords, loops)).toEqual([]);
    expect(gateRecords.entries).toEqual([]);
  });

  it('artist-referral records Tim commission terms and abuse guardrail', () => {
    const loop = loops.entries.find(l => l.id === 'artist-referral');
    expect(loop.contract.referralCommission).toEqual({
      revenueSharePercent: 50,
      durationMonths: 24,
      perConversionCapUsd: null,
    });
    expect(loop.guardrail).toEqual({
      metric: 'self-referral or duplicate referral abuse rate',
      threshold: 0.02,
    });
    expect(validateLoopContract(loop, 'artist-referral')).toEqual([]);
  });

  it('every loop has yc_validation and neon_review plus a brief on disk', () => {
    for (const loop of loops.entries) {
      expect(validateLoopContract(loop, loop.id)).toEqual([]);
      expect(loop.contract.gates).toContain('yc_validation');
      expect(loop.contract.gates).toContain('neon_review');
      expect(existsSync(join(repoRoot, loop.contract.briefPath))).toBe(true);
    }
  });

  it('changes contract inputs and recomputes loop version', () => {
    const loop = loops.entries.find(l => l.id === 'via-jovie-footer');
    const before = loopVersionSha256FromEntry(loop);
    const after = loopVersionSha256FromEntry({
      ...loop,
      contract: {
        ...loop.contract,
        offer: { ...loop.contract.offer, id: 'other-offer' },
      },
    });
    expect(after).not.toBe(before);
  });

  it('folds positioning-variants.json into positioning-hero loop version', () => {
    const loop = loops.entries.find(l => l.id === 'positioning-hero');
    const withCanon = loopVersionSha256FromEntry(loop, repoRoot);
    const withoutCanon = loopVersionSha256FromEntry(loop);
    expect(withCanon).not.toBe(withoutCanon);
  });

  it('auto-start is red without yc or neon pass records', () => {
    const loop = loops.entries.find(l => l.id === 'claim-link-outreach');
    const result = evaluateAutoStartGates(loop, gateRecords);
    expect(result.mayStart).toBe(false);
    const yc = result.gates.find(g => g.id === 'yc_validation');
    const neon = result.gates.find(g => g.id === 'neon_review');
    expect(yc?.status).toBe('red');
    expect(neon?.status).toBe('red');
  });

  it('accepts a valid yc pass record when version matches', () => {
    const loop = loops.entries.find(l => l.id === 'seo-gsc-pages');
    const version = loopVersionSha256FromEntry(loop);
    const rows = {
      entries: [
        {
          loopId: 'seo-gsc-pages',
          loopVersionSha256: version,
          gate: 'yc_validation',
          verdict: 'pass',
          at: '2026-12-29T12:00:00.000Z',
          source: 'tim-yc-agent',
          rationale: 'Loop scope is clear and compliant.',
        },
        {
          loopId: 'seo-gsc-pages',
          loopVersionSha256: version,
          gate: 'neon_review',
          verdict: 'pass',
          at: '2026-12-29T12:00:00.000Z',
          reviewerModel: gateRecords.neonReviewerModel,
          findings: 'No blockers in brief.',
          reviewOnly: true,
        },
      ],
    };
    const result = evaluateAutoStartGates(loop, rows);
    expect(result.gates.find(g => g.id === 'yc_validation')?.status).toBe(
      'green'
    );
    expect(result.gates.find(g => g.id === 'neon_review')?.status).toBe(
      'green'
    );
    expect(result.mayStart).toBe(false);
  });
});

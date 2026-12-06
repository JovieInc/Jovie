// ci-lane: script-contract-vitest group=prod-cert-browser
import { describe, expect, it, vi } from 'vitest';
import { fileOverallIssue } from '../../prod-cert.mjs';
import { certificationVerdict, SURFACE_IDS } from '../prod-cert.mjs';
import {
  persistAndReadback,
  verifyLedgerReadback,
} from '../prod-cert-readback.mjs';
import { caseChecks, SHA } from './fixtures/prod-cert-fakes.mjs';

const receipts = SURFACE_IDS.map(surface => ({
  surface,
  sha: SHA,
  status: 'passed',
  deploymentId: 'dpl_1',
  checks: caseChecks(surface),
}));
const verdict = certificationVerdict(receipts, { servedSha: SHA });
const body = () =>
  JSON.parse(
    JSON.stringify({
      ledger: 'present',
      servedSha: SHA,
      certificate: verdict,
      surfaces: Object.fromEntries(
        receipts.map(receipt => [receipt.surface, { latest: receipt }])
      ),
    })
  );

describe('persisted certificate readback', () => {
  it('POSTs before independently reading exact stored proof and only then closes the issue', async () => {
    const events = [];
    const { readback } = await persistAndReadback({
      receipts,
      judged: receipts,
      verdict,
      origin: 'https://jov.ie',
      secret: 'test-only',
      post: async () => {
        events.push('post');
        return { ok: true };
      },
      fetchImpl: async () => {
        events.push('get');
        return Response.json(body());
      },
    });
    const close = vi.fn();
    await fileOverallIssue(verdict, {
      ledgerReadback: readback,
      deps: { close, upsert: vi.fn() },
    });
    expect(events).toEqual(['post', 'get']);
    expect(readback.checkIdentityDigest).toMatch(/^[0-9a-f]{64}$/u);
    expect(close).toHaveBeenCalledOnce();
  });

  it('does not GET or close after a rejected POST', async () => {
    const get = vi.fn();
    await expect(
      persistAndReadback({
        receipts,
        judged: receipts,
        verdict,
        origin: 'https://jov.ie',
        secret: 'test-only',
        post: async () => {
          throw new Error('ledger POST HTTP 422');
        },
        fetchImpl: get,
      })
    ).rejects.toThrow('ledger POST HTTP 422');
    expect(get).not.toHaveBeenCalled();
    const close = vi.fn();
    const upsert = vi.fn();
    await fileOverallIssue(verdict, {
      ledgerReadback: { status: 'failed' },
      deps: { close, upsert },
    });
    expect(close).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledOnce();
  });

  it.each([
    [
      'wrong served release',
      row => {
        row.servedSha = 'b'.repeat(40);
      },
    ],
    [
      'false certificate boolean',
      row => {
        row.certificate.certified = false;
      },
    ],
    [
      'missing required case',
      row => {
        row.certificate.scoreboard.cases.pop();
      },
    ],
    [
      'different harness',
      row => {
        row.surfaces.landing.latest.checks[0].evidence.harnessSha = 'b'.repeat(
          40
        );
      },
    ],
    [
      'different observation time',
      row => {
        row.surfaces.landing.latest.checks[0].endedAt =
          '2026-11-30T00:00:00.000Z';
      },
    ],
  ])('refuses %s even when POST returned success', (_, mutate) => {
    const stored = body();
    mutate(stored);
    expect(() => verifyLedgerReadback(verdict, receipts, stored)).toThrow(
      /ledger readback/u
    );
  });
});

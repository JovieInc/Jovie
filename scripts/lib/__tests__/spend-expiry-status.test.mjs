import { describe, expect, it } from 'vitest';
import { loadRegistry } from '../../credentials-spend-check.mjs';
import {
  evaluateRegistry,
  validateSpendLedger,
} from '../credentials-registry.mjs';
import {
  billingCapPeriodKey,
  billingCycleSnapshotErrors,
  capSpendObservation,
} from '../credentials-registry-rules.mjs';

const ledgerSchema = 'jovie.spend-ledger/v1';
const credentialSchema = 'jovie.credentials-registry/v1';
const bankedReset = '2026-10-29T19:10:07Z';
const afterDeadline = Date.parse('2026-11-07T00:00:00Z');

function codexFourthExpiry(status) {
  return evaluateRegistry({
    credentials: { schema: credentialSchema, credentials: [], stores: [] },
    spend: {
      schema: ledgerSchema,
      providers: [
        {
          id: 'codex-fourth',
          label: 'Codex subscription capacity: fourth (pro)',
          owner: 'gem-lanes',
          expiries: [
            {
              id: 'banked-reset-1',
              label: 'banked rate-limit reset redemption deadline',
              expiresAt: bankedReset,
              status,
            },
          ],
        },
      ],
    },
    nowMs: afterDeadline,
  });
}

function fourthExpiryFindings(status) {
  return codexFourthExpiry(status).findings.filter(item =>
    item.fingerprint.startsWith('spend-expiry:codex-fourth')
  );
}

describe('resolved spend expiries', () => {
  it('stops alerting once a dated spend expiry is resolved as lapsed', () => {
    expect(fourthExpiryFindings('lapsed')).toEqual([]);
  });

  it('stops alerting for redeemed and superseded spend expiries', () => {
    expect(fourthExpiryFindings('redeemed')).toEqual([]);
    expect(fourthExpiryFindings('superseded')).toEqual([]);
  });

  it('rejects an unknown spend expiry status instead of silently muting it', () => {
    expect(
      validateSpendLedger({
        schema: ledgerSchema,
        providers: [
          {
            id: 'codex-fourth',
            expiries: [
              {
                id: 'banked-reset-1',
                label: 'banked rate-limit reset redemption deadline',
                expiresAt: bankedReset,
                status: 'lapzed',
              },
            ],
          },
        ],
      })
    ).toEqual(['codex-fourth: banked-reset-1: unknown expiry status lapzed']);
  });

  it.each([undefined, 'active'])(
    'still alerts for expiry status %s',
    status => {
      expect(fourthExpiryFindings(status).length).toBeGreaterThan(0);
    }
  );
});

describe('committed registry', () => {
  const { credentials: creds, spend: ledger } = loadRegistry();

  it('records the lapsed codex-fourth banked reset instead of re-alerting forever', () => {
    const fourth = ledger.providers.find(
      provider => provider.id === 'codex-fourth'
    );
    expect(fourth?.expiries).toEqual([
      expect.objectContaining({
        id: 'banked-reset-1',
        status: 'lapsed',
        expiresAt: bankedReset,
      }),
    ]);
    const { findings } = evaluateRegistry({
      credentials: creds,
      spend: ledger,
      nowMs: afterDeadline,
    });
    expect(
      findings.filter(item =>
        item.fingerprint.startsWith('spend-expiry:codex-fourth')
      )
    ).toEqual([]);
  });
});

describe('billing-cycle cap observation (JOV-17193)', () => {
  const { credentials: creds, spend: ledger } = loadRegistry();
  const entry = {
    id: 'vercel-team-usage',
    cap: {
      amountUsd: 250,
      period: 'billing-cycle',
      periodKey: '2026-11-14..2026-12-14',
    },
    snapshot: {
      observedAt: '2026-12-07T19:08:19Z',
      spentUsd: 251.79,
      periodKey: '2026-11-14..2026-12-14',
    },
  };

  it('drops a closed-cycle snapshot when no live read exists', () => {
    expect(
      capSpendObservation(
        entry,
        entry.snapshot,
        null,
        Date.parse('2026-12-29T18:00:00Z')
      )
    ).toBeNull();
  });

  it('fingerprints alerts on the active billing cycle', () => {
    expect(
      billingCapPeriodKey(
        entry,
        entry.snapshot,
        Date.parse('2026-12-29T18:00:00Z')
      )
    ).toBe('2026-12-15..2027-01-14');
  });

  it('drops a closed-cycle snapshot that omitted periodKey (JOV-18491)', () => {
    const stale = {
      ...entry,
      snapshot: {
        observedAt: '2026-12-07T19:08:19Z',
        spentUsd: 251.79,
      },
    };
    expect(
      capSpendObservation(
        stale,
        stale.snapshot,
        null,
        Date.parse('2026-12-30T16:00:00Z')
      )
    ).toBeNull();
  });

  it('does not re-fire the 100% cap from the committed Dec 7 amount', () => {
    const { findings } = evaluateRegistry({
      credentials: creds,
      spend: {
        ...ledger,
        providers: ledger.providers.map(provider =>
          provider.id === 'vercel-team-usage'
            ? {
                ...provider,
                snapshot: {
                  observedAt: '2026-12-07T19:08:19Z',
                  spentUsd: 251.79,
                  periodKey: '2026-11-14..2026-12-14',
                },
              }
            : provider
        ),
      },
      nowMs: Date.parse('2026-12-30T16:00:00Z'),
    });
    expect(
      findings.filter(item =>
        item.fingerprint.startsWith('spend-cap:vercel-team-usage:')
      )
    ).toEqual([]);
  });

  it('keeps a current-cycle snapshot that names its period', () => {
    const current = {
      ...entry,
      snapshot: {
        observedAt: '2026-12-30T20:20:00Z',
        spentUsd: 126.56,
        periodKey: '2026-12-15..2027-01-14',
      },
    };
    expect(
      capSpendObservation(
        current,
        current.snapshot,
        null,
        Date.parse('2026-12-30T20:20:00Z')
      )
    ).toEqual(current.snapshot);
  });

  it('requires periodKey on a billing-cycle snapshot', () => {
    expect(
      billingCycleSnapshotErrors({
        id: 'vercel-team-usage',
        cap: { period: 'billing-cycle' },
        snapshot: { observedAt: '2026-12-07T19:08:19Z', spentUsd: 251.79 },
      })
    ).toEqual([
      'vercel-team-usage: billing-cycle snapshot.periodKey is required',
    ]);
    expect(validateSpendLedger(ledger)).toEqual([]);
  });

  it('does not file JOV-18491 from the committed current-cycle snapshot', () => {
    const team = ledger.providers.find(
      provider => provider.id === 'vercel-team-usage'
    );
    expect(team?.snapshot?.periodKey).toBe('2026-12-15..2027-01-14');
    expect(team?.snapshot?.spentUsd).toBeLessThan(250);
    const { findings } = evaluateRegistry({
      credentials: creds,
      spend: ledger,
      nowMs: Date.parse('2026-12-30T20:20:00Z'),
    });
    expect(
      findings.filter(
        item =>
          item.fingerprint ===
          'spend-cap:vercel-team-usage:2026-12-15..2027-01-14:100'
      )
    ).toEqual([]);
  });
});

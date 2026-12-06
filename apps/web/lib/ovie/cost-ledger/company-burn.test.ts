import { describe, expect, it } from 'vitest';
import { decodeCompanyBurn } from './company-burn';

const now = new Date('2026-07-10T00:00:00Z');
const line = {
  id: 'sample',
  vendor: 'Example',
  kind: 'subscription',
  funding: 'cash',
  monthlyCents: null,
  source: 'billing-email',
  lastReadAt: '2026-07-07T00:00:00Z',
  lastChargeStatus: 'declined',
  evidenceState: 'observed',
};

describe('decodeCompanyBurn', () => {
  it('preserves payment and unreadable states while applying cadence-specific freshness', () => {
    const result = decodeCompanyBurn(
      {
        lines: [
          line,
          {
            ...line,
            id: 'metered',
            kind: 'metered',
            funding: 'credit',
            unreadableReason: 'unavailable',
          },
          { ...line, id: 'older', lastReadAt: '2026-06-01T00:00:00Z' },
          { ...line, id: 'missing', lastReadAt: null },
        ],
      },
      now
    );

    expect(result).toMatchObject({
      cashMonthlyCents: null,
      creditMonthlyCents: null,
      cashEquivalent: false,
      hasIncompleteReadings: true,
      lines: [
        { evidenceState: 'observed', ageDays: 3, lastChargeStatus: 'declined' },
        { evidenceState: 'stale', ageDays: 3, unreadableReason: 'unavailable' },
        { evidenceState: 'stale', ageDays: 39 },
        { evidenceState: 'unknown', ageDays: null },
      ],
    });
  });

  it('keeps measured credit usage separate from missing cash data', () => {
    const result = decodeCompanyBurn(
      {
        lines: [{ ...line, funding: 'credit', monthlyCents: 0 }],
      },
      now
    );

    expect(result).toMatchObject({
      cashMonthlyCents: null,
      creditMonthlyCents: 0,
      hasIncompleteReadings: false,
    });
  });

  it('rejects missing, malformed, duplicate or future readings', () => {
    for (const payload of [
      null,
      { lines: [] },
      { lines: [line, line] },
      { lines: [{ ...line, lastReadAt: 'invalid' }] },
      { lines: [{ ...line, lastReadAt: '2026-07-11T00:00:00Z' }] },
    ]) {
      expect(decodeCompanyBurn(payload, now)).toBeNull();
    }
  });
});

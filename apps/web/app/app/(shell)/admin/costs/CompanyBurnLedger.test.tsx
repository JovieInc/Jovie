import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { decodeCompanyBurn } from '@/lib/ovie/cost-ledger/company-burn';
import { CompanyBurnLedger } from './CompanyBurnLedger';

describe('CompanyBurnLedger', () => {
  it('shows an unavailable feed without displaying totals', () => {
    render(<CompanyBurnLedger ledger={null} />);

    expect(
      screen.getByText('Awaiting company burn readings.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Monthly cash burn')).not.toBeInTheDocument();
  });

  it('shows both funding totals and the reading alerts on the affected line', () => {
    const ledger = decodeCompanyBurn(
      {
        lines: [
          {
            id: 'metered',
            vendor: 'Example service',
            kind: 'metered',
            funding: 'cash',
            monthlyCents: null,
            source: 'vendor-billing-api',
            lastReadAt: '2026-07-07T00:00:00Z',
            lastChargeStatus: 'declined',
            unreadableReason: 'source unavailable',
            evidenceState: 'observed',
          },
        ],
      },
      new Date('2026-07-10T00:00:00Z')
    );

    render(<CompanyBurnLedger ledger={ledger} />);

    expect(screen.getByText('Monthly cash burn')).toBeInTheDocument();
    expect(screen.getByText('Monthly credit usage')).toBeInTheDocument();
    const line = within(
      screen.getByRole('listitem', { name: 'Example service' })
    );
    expect(line.getByText('stale')).toBeInTheDocument();
    expect(line.getByText('Payment declined')).toBeInTheDocument();
    expect(line.getByText('Source unreadable')).toBeInTheDocument();
    expect(line.getByText(/3d ago/)).toBeInTheDocument();
  });
});

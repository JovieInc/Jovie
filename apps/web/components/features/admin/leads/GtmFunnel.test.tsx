import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GtmFunnelSkeleton } from './GtmFunnel';

vi.mock('server-only', () => ({}));

import { formatSharePercent, getClampedPercent } from './percentages';

it('reserves four pairs of values and a summary', () => {
  const { container } = render(<GtmFunnelSkeleton />);
  expect(container.querySelectorAll('.skeleton')).toHaveLength(9);
});
describe('getClampedPercent', () => {
  it('returns the rounded percentage for normal funnel ratios', () => {
    expect(getClampedPercent(50, 100)).toBe(50);
    expect(getClampedPercent(100, 100)).toBe(100);
  });

  it('returns zero when the numerator is empty or the denominator is invalid', () => {
    expect(getClampedPercent(0, 100)).toBe(0);
    expect(getClampedPercent(50, -100)).toBe(0);
    expect(getClampedPercent(1, 0)).toBe(0);
  });

  it('keeps impossible funnel rates inside the visible percentage range', () => {
    expect(getClampedPercent(125, 100)).toBe(100);
    expect(getClampedPercent(-5, 100)).toBe(0);
  });
});

describe('formatSharePercent', () => {
  it('never rounds a non-zero count to 0%', () => {
    expect(formatSharePercent(1, 551)).toBe('<1%');
    expect(formatSharePercent(0, 551)).toBe('0%');
  });

  it('never rounds a partial share up to 100%', () => {
    expect(formatSharePercent(550, 551)).toBe('>99%');
    expect(formatSharePercent(551, 551)).toBe('100%');
  });

  it('shows -- when there is no denominator', () => {
    expect(formatSharePercent(3, 0)).toBe('--');
  });
});

describe('JOV-5466 token retire', () => {
  it('does not keep retired --linear-app-* tokens', () => {
    const source = readFileSync(resolve(__dirname, './GtmFunnel.tsx'), 'utf8');
    expect(source).not.toMatch(/--linear-app-/);
  });
});

vi.mock('@/lib/leads/reporting', () => ({
  getLeadFunnelReport: vi.fn(async () => ({
    summary: { contacted: 0, claimClicks: 0, signups: 0, paidConversions: 0 },
  })),
}));

describe('GtmFunnel drop-off rates', () => {
  it('computes disqualified and rejected percentages against total leads', async () => {
    const { render, screen } = await import('@testing-library/react');
    const { GtmFunnel } = await import('./GtmFunnel');

    render(
      await GtmFunnel({
        counts: {
          discovered: 145,
          qualified: 38,
          disqualified: 361,
          approved: 0,
          ingested: 6,
          rejected: 1,
        },
      })
    );

    expect(screen.getByText(/361 Disqualified \(66%\)/)).toBeInTheDocument();
    expect(screen.getByText(/1 Rejected \(<1%\)/)).toBeInTheDocument();
    expect(screen.getByTestId('gtm-pipeline-scope')).toHaveTextContent(
      'All time · outreach leads · 551 total leads'
    );
  });
});

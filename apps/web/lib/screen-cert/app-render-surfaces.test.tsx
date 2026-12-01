import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isAppRenderSurfaceId } from './app-render-surfaces';
import { FleetAgentsRenderFixture } from './FleetAgentsRenderFixture';
import { LibraryCatalogRenderFixture } from './LibraryCatalogRenderFixture';
import { MetadataAgentRenderFixture } from './MetadataAgentRenderFixture';
import { ReferralLinkRenderFixture } from './ReferralLinkRenderFixture';

const DEAD_END = /unavailable|not available|coming soon/i;

describe('app render surfaces for PR visual capture (JOV-5459)', () => {
  it('admits only the registered fixture ids', () => {
    expect(isAppRenderSurfaceId('library-catalog')).toBe(true);
    expect(isAppRenderSurfaceId('library-work')).toBe(true);
    expect(isAppRenderSurfaceId('metadata-agent')).toBe(true);
    expect(isAppRenderSurfaceId('referral-link')).toBe(true);
    expect(isAppRenderSurfaceId('fleet-agents')).toBe(true);
    expect(isAppRenderSurfaceId('settings-connectors')).toBe(true);
    expect(isAppRenderSurfaceId('profile')).toBe(false);
  });

  it('renders the real catalog columns with every row state and no dataless column', () => {
    render(<LibraryCatalogRenderFixture />);
    const fixture = screen.getByTestId('library-catalog-render-fixture');
    for (const title of ['Take Me Over', 'Night Drive', 'Summer Lights'])
      expect(within(fixture).getByText(title)).toBeInTheDocument();
    expect(
      within(fixture).queryByRole('columnheader', {
        name: /^(?:BPM|Key|Energy|Rating)$/,
      })
    ).not.toBeInTheDocument();
    expect(
      within(fixture).getByRole('img', { name: 'Length: Not Set' })
    ).toBeInTheDocument();
    expect(fixture.textContent).not.toMatch(DEAD_END);
  });

  it('renders the populated metadata panel without a request', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<MetadataAgentRenderFixture />);
    const fixture = screen.getByTestId('metadata-agent-render-fixture');
    expect(
      within(fixture).getByRole('heading', {
        name: 'Xperi Submission Ops For Take Me Over',
      })
    ).toBeInTheDocument();
    expect(within(fixture).getByText('Missing Fields')).toBeInTheDocument();
    expect(fixture.textContent).not.toMatch(DEAD_END);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('renders the fleet roster with unverified readiness and unknown activity', () => {
    render(<FleetAgentsRenderFixture />);
    const fixture = screen.getByTestId('fleet-agents-render-fixture');
    expect(
      within(fixture).getByTestId('ovie-fleet-agents-table')
    ).toBeInTheDocument();
    expect(within(fixture).getByText('Summer')).toBeInTheDocument();
    const rows = fixture.querySelectorAll(
      'tbody tr[data-testid^="fleet-agent-row-"]'
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(within(fixture).getAllByText('Unverified')).toHaveLength(
      rows.length
    );
    expect(within(fixture).getAllByText('Unknown')).toHaveLength(rows.length);
    expect(
      within(fixture).getByTestId('fleet-agent-observation')
    ).toHaveAttribute('data-source-status', 'unknown');
    expect(fixture.textContent).not.toMatch(DEAD_END);
  });

  it('renders the referral section loaded and reserved, with no payout claim', () => {
    render(<ReferralLinkRenderFixture />);
    const loaded = screen.getByTestId('referral-link-loaded');
    expect(within(loaded).getByText('Referral link')).toBeInTheDocument();
    expect(
      within(loaded).getByText('https://jov.ie/signup?ref=fixture-code')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('referral-link-loading')).getByText(
        'Referral link'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('referral-link-render-fixture').textContent
    ).not.toMatch(/earn|commission|payout|%/i);
  });
});

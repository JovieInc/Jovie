import { TooltipProvider } from '@jovie/ui';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isAppRenderSurfaceId } from './app-render-surfaces';
import { ChatToolResultRenderFixture } from './ChatToolResultRenderFixture';
import { LibraryCatalogRenderFixture } from './LibraryCatalogRenderFixture';
import { MetadataAgentRenderFixture } from './MetadataAgentRenderFixture';
import { ReferralLinkRenderFixture } from './ReferralLinkRenderFixture';
import { ReleaseFaceApprovalsRenderFixture } from './ReleaseFaceApprovalsRenderFixture';

const DEAD_END = /unavailable|not available|coming soon/i;

describe('app render surfaces for PR visual capture (JOV-5459)', () => {
  it('admits only the registered fixture ids', () => {
    expect(isAppRenderSurfaceId('chat-tool-result')).toBe(true);
    expect(isAppRenderSurfaceId('library-catalog')).toBe(true);
    expect(isAppRenderSurfaceId('library-work')).toBe(true);
    expect(isAppRenderSurfaceId('metadata-agent')).toBe(true);
    expect(isAppRenderSurfaceId('referral-link')).toBe(true);
    expect(isAppRenderSurfaceId('settings-connectors')).toBe(true);
    expect(isAppRenderSurfaceId('profile')).toBe(false);
  });

  it('renders the Markdoc entity and revenue tool card in the same chat turn', async () => {
    render(
      <TooltipProvider>
        <ChatToolResultRenderFixture />
      </TooltipProvider>
    );
    const thread = within(
      screen.getByTestId('chat-tool-result-render-fixture')
    );
    expect(thread.getByText('Show me the revenue trend.')).toBeInTheDocument();
    expect(await thread.findByTestId('entity-mention-span')).toHaveTextContent(
      'Northstar Records'
    );
    const card = within(thread.getByTestId('chat-ops-data-card'));
    expect(card.getByTestId('chat-ops-data-card-hero-delta')).toHaveTextContent(
      '+100%'
    );
    expect(card.getByTestId('chat-ops-data-card-facts')).toHaveTextContent(
      'Paying'
    );
    expect(card.getByTestId('chat-ops-data-card-chart')).toHaveTextContent(
      '30 days ago'
    );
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

  it('renders the release review fixture with both decision states', () => {
    expect(isAppRenderSurfaceId('release-face-approvals')).toBe(true);
    render(<ReleaseFaceApprovalsRenderFixture />);
    const fixture = within(
      screen.getByTestId('release-face-approvals-render-fixture')
    );
    const [approved, unapproved] = fixture.getAllByRole('listitem');
    expect(within(approved).getByText('Face 1')).toBeVisible();
    expect(within(approved).getByText('Approved')).toBeVisible();
    expect(within(unapproved).getByText('Face 2')).toBeVisible();
    expect(within(unapproved).getByText('Unapproved')).toBeVisible();
    expect(
      fixture.getByRole('button', { name: 'Save face status' })
    ).toBeEnabled();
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

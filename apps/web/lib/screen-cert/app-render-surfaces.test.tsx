import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isAppRenderSurfaceId } from './app-render-surfaces';
import { ChatToolResultRenderFixture } from './ChatToolResultRenderFixture';
import { LibraryCatalogRenderFixture } from './LibraryCatalogRenderFixture';
import { MetadataAgentRenderFixture } from './MetadataAgentRenderFixture';
import { RecordingTakesRenderFixture } from './RecordingTakesRenderFixture';
import { ReferralLinkRenderFixture } from './ReferralLinkRenderFixture';

const DEAD_END = /unavailable|not available|coming soon/i;

describe('app render surfaces for PR visual capture (JOV-5459)', () => {
  it('admits only the registered fixture ids', () => {
    expect(isAppRenderSurfaceId('chat-tool-result')).toBe(true);
    expect(isAppRenderSurfaceId('library-catalog')).toBe(true);
    expect(isAppRenderSurfaceId('library-work')).toBe(true);
    expect(isAppRenderSurfaceId('metadata-agent')).toBe(true);
    expect(isAppRenderSurfaceId('referral-link')).toBe(true);
    expect(isAppRenderSurfaceId('settings-connectors')).toBe(true);
    expect(isAppRenderSurfaceId('task-recording-takes')).toBe(true);
    expect(isAppRenderSurfaceId('profile')).toBe(false);
  });

  it('renders the revenue tool card and the saved merch preview in chat', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <ChatToolResultRenderFixture />
        </TooltipProvider>
      </QueryClientProvider>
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
    expect(
      thread.getByRole('img', { name: 'Never Say a Word Tee design' })
    ).toBeVisible();
    expect(thread.getByRole('button', { name: 'Select' })).toBeEnabled();
  });

  it('renders the real catalog columns with every row state and no dataless column', () => {
    render(<LibraryCatalogRenderFixture />);
    const fixture = screen.getByTestId('library-catalog-render-fixture');
    for (const title of ['Night Ferry', 'Harbour Static', 'Paper Satellites'])
      expect(within(fixture).getByText(title).textContent).toBe(title);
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
        name: 'Xperi Submission Ops For Night Ferry',
      })
    ).toBeInTheDocument();
    expect(within(fixture).getByText('Missing Fields')).toBeInTheDocument();
    expect(fixture.textContent).not.toMatch(DEAD_END);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('renders the real takes sheet with one take in every save state', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<RecordingTakesRenderFixture />);
    const sheet = within(
      within(screen.getByTestId('recording-takes-render-fixture')).getByTestId(
        'teleprompter-studio-takes'
      )
    );
    expect(sheet.getByRole('button', { name: 'Keeper' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    const [saved, saving] = sheet.getAllByRole('button', {
      name: 'Mark Keeper',
    });
    expect(saved).toBeEnabled();
    expect(saving).toBeDisabled();
    expect(sheet.getByText('Saving…')).toBeInTheDocument();
    expect(sheet.getByText("Didn't save")).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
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

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { track } from '@/lib/analytics';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  CLI_DOCUMENTED_COMMANDS,
  CLI_FAQ_ITEMS,
  CLI_HEADLINE,
  CLI_LINK_COMMAND,
  CLI_PRIMARY_CTA_LABEL,
  CliLandingPage,
} from './CliLandingPage';

vi.mock('@/lib/analytics', () => ({ track: vi.fn(), page: vi.fn() }));

describe('CliLandingPage certificate', () => {
  beforeEach(() => {
    vi.mocked(track).mockClear();
  });

  it('renders the documented CLI surface axe-clean', async () => {
    const { container } = render(<CliLandingPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: CLI_HEADLINE })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: CLI_PRIMARY_CTA_LABEL })[0]
    ).toHaveAttribute('href', '#install');
    expect(screen.getAllByText(CLI_LINK_COMMAND).length).toBeGreaterThan(0);
    expect(
      screen
        .getByRole('heading', { name: 'Install' })
        .closest('.public-container')
    ).not.toBeNull();
    expect(screen.getByTestId('cli-link-demo-player')).toBeInTheDocument();
    expect(screen.getByTestId('cli-copy-link-command')).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Make A Smart Link Command' })
    ).toBeInTheDocument();
    const reference = screen.getByRole('region', { name: 'CLI reference' });
    expect(
      within(reference).getByText(/In Claude, open Settings/)
    ).toHaveTextContent(/Connectors.*Add custom connector.*No sign-in/);
    expect(
      within(reference).getByText(/Search returns ranked/)
    ).toHaveTextContent(/Fetch returns.*Resolve returns/);
    expect(
      within(reference).getByText(/Find Daft Punk on Spotify/)
    ).toHaveTextContent(/Where can I listen to Get Lucky/);
    for (const { command } of CLI_DOCUMENTED_COMMANDS) {
      expect(within(reference).getAllByText(command)).toHaveLength(1);
    }
    expect(
      within(reference).getByRole('heading', {
        level: 3,
        name: 'JavaScript client',
      })
    ).toHaveAttribute('id', 'javascript-client');
    expect(within(reference).getByText('npm install @jovie/cli')).toBeVisible();
    expect(
      within(reference).getByText(/await fetchArtist\('tim'\)/)
    ).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('opens a question and records the CLI FAQ event', async () => {
    const user = userEvent.setup();
    const { container } = render(<CliLandingPage />);
    const first = CLI_FAQ_ITEMS[0];
    const trigger = screen.getByRole('button', { name: first.question });

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(first.answer)).toBeVisible();
    expect(track).toHaveBeenCalledWith('cli_faq_opened', {
      source: 'cli',
      question: first.question,
      index: 0,
    });
    await expectNoA11yViolations(container);

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('shows the minimum supported Node release in the runtime FAQ', async () => {
    const user = userEvent.setup();
    render(<CliLandingPage />);
    await user.click(
      screen.getByRole('button', {
        name: 'Which Node.js version does it need?',
      })
    );
    expect(screen.getByText(/Node\.js 24\.24\.0 or later/)).toBeVisible();
  });
});

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AudienceOverview } from './AudienceOverview';
import { makeAudienceOverview } from './AudienceOverview.fixtures';

vi.mock('@/features/dashboard/molecules/AudienceWorkspaceSwitch', () => ({
  AudienceWorkspaceSwitch: () => <nav aria-label='Audience Workspace' />,
}));

describe('AudienceOverview', () => {
  it('leads with one number, one sentence and the growth chart', async () => {
    const { container } = render(
      <AudienceOverview {...makeAudienceOverview(1_204, 312, 86)} />
    );

    expect(screen.getByText('1,204')).toBeVisible();
    expect(screen.getByText('people')).toBeVisible();
    expect(screen.getByText('86 joined in the last 30 days.')).toBeVisible();
    const chart = screen.getByTestId('audience-overview-growth');
    expect(chart).toHaveAttribute('role', 'img');
    expect(chart.getAttribute('aria-label')).toContain('to 1,204');
    await expectNoA11yViolations(container);
  });

  it('lists named people with where, the last thing they did, and when', () => {
    render(<AudienceOverview {...makeAudienceOverview(20, 312, 9)} />);

    const rows = screen.getAllByTestId('audience-overview-person');
    expect(rows).toHaveLength(20);
    const first = rows[0] as HTMLElement;
    expect(within(first).getByText('Maja Ehrling')).toBeInTheDocument();
    expect(within(first).getByText('Gothenburg')).toBeInTheDocument();
    expect(
      within(first).getAllByText('Saved date for Slow Weather')
    ).not.toHaveLength(0);
    expect(within(first).getByText('2m')).toBeInTheDocument();
    expect(screen.queryByText(/Anonymous visitor/)).toBeNull();
    expect(screen.queryByText(/Dormant/)).toBeNull();
  });

  it('closes with one quiet line that opens the full list', () => {
    render(<AudienceOverview {...makeAudienceOverview(20, 312, 9)} />);

    const link = screen.getByRole('link', {
      name: "And 312 visitors who haven't left a name",
    });
    expect(link).toHaveAttribute('href', APP_ROUTES.CONTACTS_AUDIENCE_LIST);
  });

  it('says how to get the first name, with one button, when nobody has left one', () => {
    render(<AudienceOverview {...makeAudienceOverview(0, 312, 0)} />);

    expect(screen.getByText("Get Your First Fan's Name")).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Share Your Profile' })
    ).toHaveAttribute('href', APP_ROUTES.CHAT_PROFILE_PANEL);
    expect(screen.queryByTestId('audience-overview-person')).toBeNull();
    expect(screen.queryByTestId('audience-overview-growth')).toBeNull();
    expect(screen.getByTestId('audience-overview-anonymous')).toHaveTextContent(
      "And 312 visitors who haven't left a name"
    );
  });

  it('hides the visitor line when there are no anonymous visitors', () => {
    render(<AudienceOverview {...makeAudienceOverview(1, 0, 1)} />);

    expect(screen.getByText('person')).toBeVisible();
    expect(
      screen.getByText('1 person joined in the last 30 days.')
    ).toBeVisible();
    expect(screen.queryByTestId('audience-overview-anonymous')).toBeNull();
    expect(screen.queryByTestId('audience-overview-growth')).toBeNull();
  });

  it('keeps the list at twenty rows for a large audience', () => {
    render(<AudienceOverview {...makeAudienceOverview(5_000, 18_420, 412)} />);

    expect(screen.getByText('5,000')).toBeVisible();
    expect(screen.getAllByTestId('audience-overview-person')).toHaveLength(20);
    expect(
      screen.getByText("And 18,420 visitors who haven't left a name")
    ).toBeVisible();
  });
});

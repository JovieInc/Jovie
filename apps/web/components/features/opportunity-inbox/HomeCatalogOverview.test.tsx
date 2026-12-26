import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomeCatalogOverview } from './HomeCatalogOverview';
import {
  HOME_CATALOG_FIXTURE,
  HOME_CATALOG_LEAD_ONLY_FIXTURE,
} from './home-catalog.fixtures';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe('HomeCatalogOverview', () => {
  beforeEach(() => pushMock.mockReset());

  it('leads with the artist’s own release and its real numbers', async () => {
    const { container } = render(
      <HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />
    );

    expect(
      screen.getByRole('heading', { level: 2, name: /^Night Ferry, out / })
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Plan the next release' })
    ).toHaveAttribute(
      'href',
      '/app/chat?q=Help%20me%20plan%20my%20next%20release.'
    );
    await expectNoA11yViolations(container);
  });

  it('keeps the sticky question field after all metrics inside the catalog scroll area', () => {
    render(<HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />);
    const form = screen.getByLabelText('Ask Jovie').closest('form');
    const catalog = screen.getByTestId('opportunity-inbox-empty-state');
    const dock = catalog.lastElementChild;
    expect(dock).toHaveClass('sticky');
    expect(dock?.firstElementChild).toBe(form);
    expect(dock?.childElementCount).toBe(1);
    expect(dock?.previousElementSibling).toContainElement(
      screen.getByText('Visits to your links')
    );
  });

  it('lists what waits, what Jovie is doing and daily activity', () => {
    render(<HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />);

    const waiting = screen.getByRole('region', { name: 'Needs you 2' });
    expect(
      within(waiting).getByRole('link', {
        name: /^Pick a cover for the live video\s*Tomorrow$/,
      })
    ).toHaveAttribute('href', '/app/tasks?task=task-cover');
    const doing = screen.getByRole('region', { name: 'Jovie is doing 2' });
    expect(within(doing).getAllByRole('listitem')).toHaveLength(2);
    const stats = screen.getByRole('region', { name: 'Since yesterday' });
    expect(within(stats).getByText('1,284')).toBeVisible();
    expect(within(stats).getByText('Visits to your links')).toBeVisible();
  });

  it('leaves out every empty group and falls back to the release date', () => {
    render(<HomeCatalogOverview catalog={HOME_CATALOG_LEAD_ONLY_FIXTURE} />);

    expect(screen.getByText(/^Low Sun, out .*2019$/)).toBeVisible();
    expect(screen.getAllByRole('region')).toHaveLength(1);
    expect(screen.queryByText('0')).toBeNull();
  });

  it('preserves artist casing after the first letter and opens the exact task', () => {
    render(
      <HomeCatalogOverview
        catalog={{
          ...HOME_CATALOG_FIXTURE,
          lead: { ...HOME_CATALOG_FIXTURE.lead, daysUntil: 20 },
          waiting: [{ id: 'task 7', title: 'help me set up Jovie for SXSW' }],
        }}
      />
    );
    expect(screen.getByText('Night Ferry is out in 20 days')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Help me set up Jovie for SXSW' })
    ).toHaveAttribute('href', '/app/tasks?task=task%207');
  });

  it('starts a chat from the ask box and ignores a blank message', async () => {
    const user = userEvent.setup();
    render(<HomeCatalogOverview catalog={HOME_CATALOG_LEAD_ONLY_FIXTURE} />);

    const send = screen.getByRole('button', { name: 'Send To Jovie' });
    await user.click(send);
    await user.type(screen.getByLabelText('Ask Jovie'), '   ');
    await user.click(send);
    expect(pushMock).not.toHaveBeenCalled();
    await user.type(
      screen.getByLabelText('Ask Jovie'),
      'When should Low Sun go live?{Enter}'
    );
    expect(pushMock).toHaveBeenCalledWith(
      '/app/chat?q=When%20should%20Low%20Sun%20go%20live%3F'
    );
  });

  it('reaches the primary action first from the keyboard', async () => {
    const user = userEvent.setup();
    render(<HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />);

    await user.tab();
    expect(
      screen.getByRole('link', { name: 'Plan the next release' })
    ).toHaveFocus();
  });

  it('keeps a typed question through a rerender, Escape and blur', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <HomeCatalogOverview catalog={HOME_CATALOG_LEAD_ONLY_FIXTURE} />
    );
    const input = screen.getByLabelText('Ask Jovie');

    await user.type(input, 'Draft a post for Low Sun');
    rerender(<HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />);
    expect(screen.getByLabelText('Ask Jovie')).toHaveValue(
      'Draft a post for Low Sun'
    );
    expect(screen.getByLabelText('Ask Jovie')).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.tab();
    expect(screen.getByLabelText('Ask Jovie')).toHaveValue(
      'Draft a post for Low Sun'
    );
    expect(pushMock).not.toHaveBeenCalled();
  });
});

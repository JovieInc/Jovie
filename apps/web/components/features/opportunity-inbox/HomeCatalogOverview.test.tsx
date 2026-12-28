import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as mount, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomeCatalogOverview } from './HomeCatalogOverview';
import {
  HOME_CATALOG_FIXTURE,
  HOME_CATALOG_LEAD_ONLY_FIXTURE,
} from './home-catalog.fixtures';

const { cardFailed } = vi.hoisted(() => ({ cardFailed: vi.fn(() => false) }));
vi.mock('@/components/organisms/CardFailureProvider', () => ({
  CardFailureBar: () => <div role='alert'>Your card didn’t go through</div>,
  useAskBoxCardFailure: cardFailed,
}));

function render(element: React.ReactElement) {
  const client = new QueryClient();
  return mount(element, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe('HomeCatalogOverview', () => {
  beforeEach(() => pushMock.mockReset());

  it('explains a private release instead of opening its address', () => {
    render(
      <HomeCatalogOverview
        catalog={{
          ...HOME_CATALOG_FIXTURE,
          lead: {
            ...HOME_CATALOG_FIXTURE.lead,
            visitorBlocker: {
              message: 'Page private. Add a cover',
              href: '/app/library',
            },
          },
        }}
      />
    );
    expect(screen.queryByText('Open Page')).toBeNull();
    expect(screen.getByRole('link', { name: /Add a cover/ })).toHaveAttribute(
      'href',
      '/app/library'
    );
  });

  it('leads with the artist’s own release and its real numbers', async () => {
    const { container } = render(
      <HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Night Ferry' })
    ).toBeVisible();
    expect(screen.getByText('Most Opened This Week')).toBeVisible();
    expect(
      screen.getByText(
        '412 link clicks in the last 7 days. Nothing new is planned yet.'
      )
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Plan the Next One' })
    ).toHaveAttribute(
      'href',
      '/app/chat?q=Help%20me%20plan%20my%20next%20release.'
    );
    expect(screen.getByRole('link', { name: 'Open Page' })).toHaveAttribute(
      'href',
      '/paper-satellites/night-ferry'
    );
    await expectNoA11yViolations(container);
  });

  it('gives the Ask Jovie box to a failed card, then gives it back', () => {
    cardFailed.mockReturnValue(true);
    const { rerender } = render(
      <HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />
    );
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.queryByLabelText('Ask Jovie')).toBeNull();
    cardFailed.mockReturnValue(false);
    rerender(<HomeCatalogOverview catalog={{ ...HOME_CATALOG_FIXTURE }} />);
    expect(screen.getByLabelText('Ask Jovie')).toBeVisible();
  });

  it('keeps the sticky question field after all metrics inside the catalog scroll area', () => {
    render(<HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />);
    const dock = screen.getByTestId('home-ask-jovie');
    expect(dock).toContainElement(
      screen.getByLabelText('Ask Jovie').closest('form')
    );
    const catalog = screen.getByTestId('opportunity-inbox-empty-state');
    expect(catalog.lastElementChild).toBe(dock);
    expect(dock).toHaveClass('sticky');
    expect(dock?.previousElementSibling).toContainElement(
      screen.getByText('Link Clicks')
    );
  });

  it('lists what waits, what Jovie is doing and the last 30 days', () => {
    render(<HomeCatalogOverview catalog={HOME_CATALOG_FIXTURE} />);

    const waiting = screen.getByRole('region', { name: 'Waiting for You' });
    expect(
      within(waiting).getByRole('link', {
        name: /^Pick a cover for the live video\s*Tomorrow$/,
      })
    ).toHaveAttribute('href', '/app/tasks');
    const doing = screen.getByRole('region', { name: 'Jovie Is Doing' });
    expect(within(doing).getAllByRole('listitem')).toHaveLength(2);
    const stats = screen.getByRole('region', { name: 'Last 30 Days' });
    expect(within(stats).getByText('1,284')).toBeVisible();
    expect(within(stats).getByText('Link Clicks')).toBeVisible();
  });

  it('leaves out every empty group and falls back to the release date', () => {
    render(<HomeCatalogOverview catalog={HOME_CATALOG_LEAD_ONLY_FIXTURE} />);

    expect(screen.getByText('Your Newest Release')).toBeVisible();
    expect(
      screen.getByText(/^Out .*2019\. Nothing new is planned yet\.$/)
    ).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Waiting for You' })
    ).toBeNull();
    expect(screen.queryByRole('region', { name: 'Jovie Is Doing' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Last 30 Days' })).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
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
      screen.getByRole('link', { name: 'Plan the Next One' })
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

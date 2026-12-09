import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DESIGN_REVIEW_INBOX_CATALOG } from '@/lib/ovie/design-review-inbox/catalog';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DesignReviewInboxWorkbench } from './DesignReviewInboxWorkbench';

function Wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('DesignReviewInboxWorkbench', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          items: DESIGN_REVIEW_INBOX_CATALOG,
          selected: DESIGN_REVIEW_INBOX_CATALOG[0],
        })
      )
    );
  });

  it('selects another capture from the table and switches the canvas', async () => {
    const user = userEvent.setup();
    render(<DesignReviewInboxWorkbench />, { wrapper: Wrapper });
    await screen.findByTestId('design-review-inbox-workbench');

    expect(screen.getByTestId('review-canvas')).toHaveAccessibleName(
      /PR Visual Review · desktop/
    );

    await user.click(screen.getByText('mobile'));

    await waitFor(() =>
      expect(screen.getByTestId('review-canvas')).toHaveAccessibleName(
        /PR Visual Review · phone/
      )
    );
  });

  it('has no a11y violations once the catalog loads', async () => {
    const { container } = render(<DesignReviewInboxWorkbench />, {
      wrapper: Wrapper,
    });
    await screen.findByTestId('design-review-inbox-workbench');
    await expectNoA11yViolations(container);
  });

  it('loads the design review catalog and canvas for the selected capture', async () => {
    render(<DesignReviewInboxWorkbench />, { wrapper: Wrapper });
    const workbench = await screen.findByTestId(
      'design-review-inbox-workbench'
    );
    expect(workbench).toHaveAttribute('aria-busy', 'false');
    expect(
      screen.getByRole('heading', {
        name: DESIGN_REVIEW_INBOX_CATALOG[0]!.title,
        level: 2,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Send to Linear & PR' })
    ).toHaveProperty('type', 'button');
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DESIGN_REVIEW_INBOX_CATALOG } from '@/lib/ovie/design-review-inbox/catalog';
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

  it('offers Retry when it cannot load, and loads then (JOV-18373)', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ error: 'nope' }, { status: 500 })
    );
    render(<DesignReviewInboxWorkbench />, { wrapper: Wrapper });
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByTestId('design-review-inbox-workbench')
    ).toBeInTheDocument();
  });
});

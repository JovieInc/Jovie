// @coverage-via apps/web/components/features/dashboard/insights/InsightsPanel.test.tsx

import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import type * as React from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/app/insights',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/queries', () => ({
  useInsightsQuery: vi.fn(),
  useGenerateInsightsMutation: vi.fn(),
  useUpdateInsightMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { InsightsPanelView } from './InsightsPanel';

function renderPanel(
  props: Partial<React.ComponentProps<typeof InsightsPanelView>> = {}
) {
  render(
    <TooltipProvider>
      <InsightsPanelView
        insights={[]}
        isLoading={false}
        error={null}
        selectedCategory='all'
        onCategoryChange={vi.fn()}
        onGenerate={vi.fn()}
        onRetry={vi.fn()}
        isGenerating={false}
        {...props}
      />
    </TooltipProvider>
  );
}

/** Pen empty-state audit (JOV-16961): workspace texture + layout stability. */
describe('InsightsPanelView empty-state audit (JOV-16961)', () => {
  it('uses the canonical workspace empty state without decorative card chrome', () => {
    renderPanel();

    const emptyState = screen.getByTestId('insights-empty-state');
    expect(emptyState.tagName).toBe('OUTPUT');
    for (const svg of emptyState.querySelectorAll('svg')) {
      expect(svg.closest('[data-empty-state-backdrop]')).not.toBeNull();
    }
    expect(emptyState.querySelector('[data-empty-state-card]')).toBeNull();
    expect(screen.getByText('No Insights Yet')).toHaveClass('text-sm');
  });

  it('keeps the first-use texture on the true zero state only', () => {
    const first = render(
      <TooltipProvider>
        <InsightsPanelView
          insights={[]}
          isLoading={false}
          error={null}
          selectedCategory='all'
          onCategoryChange={vi.fn()}
          onGenerate={vi.fn()}
          onRetry={vi.fn()}
          isGenerating={false}
        />
      </TooltipProvider>
    );
    expect(
      first.container.querySelector('[data-empty-state-backdrop]')
    ).not.toBeNull();
    first.unmount();

    for (const props of [
      { lastRun: { insightsGenerated: 0, dataPointsAnalyzed: 1240 } },
      {
        generateFailed: true,
        generateFailure: { status: 429, nextAllowedAt: null },
      },
      { generateFailed: true, generateFailure: { status: 403 } },
      { generateFailed: true },
      { selectedCategory: 'tour' as const },
    ]) {
      const view = render(
        <TooltipProvider>
          <InsightsPanelView
            insights={[]}
            isLoading={false}
            error={null}
            selectedCategory='all'
            onCategoryChange={vi.fn()}
            onGenerate={vi.fn()}
            onRetry={vi.fn()}
            isGenerating={false}
            {...props}
          />
        </TooltipProvider>
      );
      expect(
        view.container.querySelector('[data-empty-state-backdrop]')
      ).toBeNull();
      view.unmount();
    }
  });

  it('holds the empty canvas flat while the texture paints behind it', () => {
    renderPanel();

    const emptyState = screen.getByTestId('insights-empty-state');
    const backdrop = emptyState.querySelector(
      '[data-empty-state-backdrop]'
    ) as HTMLElement;
    expect(backdrop).not.toBeNull();
    expect(backdrop.className).toContain('absolute');
    expect(backdrop.className).toContain('inset-0');
    expect(backdrop.className).toContain('pointer-events-none');
    expect(
      emptyState.querySelector('[data-empty-state-content="workspace"]')
        ?.className
    ).toContain('relative');
    expect(screen.getByText('No Insights Yet')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate insights' })
    ).toBeInTheDocument();
  });
});

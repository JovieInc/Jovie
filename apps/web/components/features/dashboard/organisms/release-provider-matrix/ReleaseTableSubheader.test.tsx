import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_RELEASE_FILTERS,
  ReleaseTableSubheader,
} from './ReleaseTableSubheader';

vi.mock('@/contexts/TableMetaContext', () => ({
  useTableMeta: () => ({ tableMeta: { rightPanelWidth: 0 } }),
}));

function renderSubheader(ui: ReactNode) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

describe('ReleaseTableSubheader', () => {
  it('keeps the release view controls available alongside active filters', async () => {
    renderSubheader(
      <ReleaseTableSubheader
        releases={[]}
        allReleases={[]}
        selectedIds={new Set()}
        filters={{ ...DEFAULT_RELEASE_FILTERS, labels: ['Independent label'] }}
        onFiltersChange={vi.fn()}
        releaseView='releases'
        onReleaseViewChange={vi.fn()}
      />
    );

    expect(
      await screen.findByRole('button', { name: 'Clear Label filter' })
    ).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'Tracks' })).toBeEnabled();
    expect(
      screen.getByRole('tab', { name: 'Releases', selected: true })
    ).toBeEnabled();
  });

  it('keeps the filter and preview glyphs at the shared 14px size', async () => {
    renderSubheader(
      <ReleaseTableSubheader
        releases={[]}
        allReleases={[]}
        selectedIds={new Set()}
        filters={DEFAULT_RELEASE_FILTERS}
        onFiltersChange={vi.fn()}
      />
    );

    // PAGE_TOOLBAR_ACTION_BUTTON_CLASS sizes glyphs at 14px; a local 12px
    // override makes these buttons lighter than every other page toolbar.
    const filter = await screen.findByRole('button', {
      name: 'Filter Releases',
    });
    const preview = screen.getByRole('button', {
      name: 'Toggle release preview',
    });
    for (const button of [filter, preview]) {
      expect(button.className).not.toMatch(/\[&_svg\]:[hw]-3(?![.\d])/);
    }
  });

  it('renders the preview toggle in the toolbar', () => {
    renderSubheader(
      <ReleaseTableSubheader
        releases={[]}
        allReleases={[]}
        selectedIds={new Set()}
        filters={DEFAULT_RELEASE_FILTERS}
        onFiltersChange={vi.fn()}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Toggle release preview' })
    ).toBeInTheDocument();
  });
});

describe('ReleaseTableSubheader control heights (JOV-12567)', () => {
  it('sits on the 28px control and 44px bar contract', () => {
    const source = readFileSync(
      resolve(__dirname, './ReleaseTableSubheader.tsx'),
      'utf8'
    );

    expect(source).toContain(
      "className={cn(LINEAR_SURFACE.toolbar, 'flex-wrap')}"
    );
    expect(source).not.toContain("'min-h-8'");
  });
});

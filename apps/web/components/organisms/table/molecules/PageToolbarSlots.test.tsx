import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQueryState } from 'nuqs';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PageToolbar } from './PageToolbar';
import {
  PageToolbarAddMenu,
  PageToolbarFilterChips,
  PageToolbarSearch,
} from './PageToolbarSlots';

function withUrl(
  searchParams = '',
  onUrlUpdate?: (event: UrlUpdateEvent) => void
) {
  function UrlWrapper({ children }: { children: ReactNode }) {
    return (
      <NuqsTestingAdapter
        searchParams={searchParams}
        onUrlUpdate={onUrlUpdate}
        hasMemory
      >
        {children}
      </NuqsTestingAdapter>
    );
  }
  return UrlWrapper;
}

function ExternalSearchWriter() {
  const [, setQuery] = useQueryState('q');
  return (
    <button type='button' onClick={() => void setQuery('daylight')}>
      Restore search
    </button>
  );
}

describe('PageToolbarSearch', () => {
  it.each(['', '?q=midnight', '?q=%20%20'])(
    'does not rewrite the URL when an untouched search mounts (%s)',
    async searchParams => {
      vi.useFakeTimers();
      const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
      const onQueryChange = vi.fn();
      const { unmount } = render(
        <PageToolbarSearch
          label='Search library'
          onQueryChange={onQueryChange}
        />,
        { wrapper: withUrl(searchParams, onUrlUpdate) }
      );
      try {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1_000);
        });
        expect(onUrlUpdate).not.toHaveBeenCalled();
        expect(onQueryChange).not.toHaveBeenCalled();
      } finally {
        unmount();
        vi.useRealTimers();
      }
    }
  );

  it('reflects external URL changes without writing them back', async () => {
    vi.useFakeTimers();
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
    const onQueryChange = vi.fn();
    const { unmount } = render(
      <>
        <ExternalSearchWriter />
        <PageToolbarSearch
          label='Search library'
          onQueryChange={onQueryChange}
        />
      </>,
      { wrapper: withUrl('?q=midnight', onUrlUpdate) }
    );
    try {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Restore search' }));
      expect(screen.getByLabelText('Search library')).toHaveValue('daylight');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(onUrlUpdate).toHaveBeenCalledTimes(1);
      expect(onUrlUpdate.mock.lastCall?.[0].searchParams.get('q')).toBe(
        'daylight'
      );
      expect(onQueryChange).not.toHaveBeenCalled();
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it('does not flush a pending edit after unmount', async () => {
    vi.useFakeTimers();
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
    const onQueryChange = vi.fn();
    const { unmount } = render(
      <PageToolbarSearch
        label='Search library'
        onQueryChange={onQueryChange}
      />,
      { wrapper: withUrl('', onUrlUpdate) }
    );
    try {
      fireEvent.change(screen.getByLabelText('Search library'), {
        target: { value: 'unsubmitted' },
      });
      unmount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(onUrlUpdate).not.toHaveBeenCalled();
      expect(onQueryChange).not.toHaveBeenCalled();
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it('writes the query to ?q= with replace, never a new history entry', async () => {
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
    const onQueryChange = vi.fn();
    render(
      <PageToolbarSearch
        label='Search library'
        debounceMs={0}
        onQueryChange={onQueryChange}
      />,
      { wrapper: withUrl('', onUrlUpdate) }
    );
    await userEvent.type(screen.getByLabelText('Search library'), 'ledger');
    await vi.waitFor(() =>
      expect(onQueryChange).toHaveBeenLastCalledWith('ledger')
    );
    const last = onUrlUpdate.mock.calls.at(-1)?.[0];
    expect(last?.searchParams.get('q')).toBe('ledger');
    expect(last?.options.history).toBe('replace');
  });

  it('restores the query from the URL and clears it on Escape', async () => {
    const onUrlUpdate = vi.fn<(event: UrlUpdateEvent) => void>();
    render(<PageToolbarSearch label='Search library' debounceMs={0} />, {
      wrapper: withUrl('?q=midnight', onUrlUpdate),
    });
    const field = screen.getByLabelText('Search library');
    expect(field).toHaveValue('midnight');
    await userEvent.type(field, '{Escape}');
    await vi.waitFor(() =>
      expect(onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.has('q')).toBe(
        false
      )
    );
  });
});

describe('PageToolbarFilterChips', () => {
  it('empty: renders nothing, so the toolbar keeps no divider for it', () => {
    const { container } = render(
      <PageToolbar
        filters={<PageToolbarFilterChips filters={[]} onRemove={vi.fn()} />}
      />
    );
    expect(
      container.querySelector('[data-page-toolbar-filter-chips]')
    ).toBeNull();
    expect(
      container.querySelectorAll('[data-page-toolbar-divider]')
    ).toHaveLength(0);
  });

  it('removes one chip or clears all, and wraps instead of truncating', async () => {
    const onRemove = vi.fn();
    const onClearAll = vi.fn();
    const { container } = render(
      <PageToolbarFilterChips
        filters={[
          { id: 'type', field: 'Type', value: 'Releases' },
          { id: 'status', field: 'Status', value: 'Scheduled' },
        ]}
        onRemove={onRemove}
        onClearAll={onClearAll}
      />
    );
    const group = screen.getByRole('list', { name: 'Applied Filters' });
    expect(group.className).toContain('flex-wrap');
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Type filter' })
    );
    expect(onRemove).toHaveBeenCalledWith('type');
    await userEvent.click(screen.getByRole('button', { name: 'Clear All' }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('hides Clear all for a single filter', () => {
    render(
      <PageToolbarFilterChips
        filters={[{ id: 'type', field: 'Type', value: 'Releases' }]}
        onRemove={vi.fn()}
        onClearAll={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'Clear All' })).toBeNull();
  });
});

describe('PageToolbarAddMenu', () => {
  it('is the primary action and runs the picked option', async () => {
    const onYouTube = vi.fn();
    const { container } = render(
      <PageToolbar
        primaryAction={
          <PageToolbarAddMenu
            options={[
              { id: 'release', label: 'Release', onSelect: vi.fn() },
              { id: 'youtube', label: 'YouTube Ledger', onSelect: onYouTube },
            ]}
          />
        }
      />
    );
    const trigger = screen.getByRole('button', { name: 'Add' });
    expect(trigger).toHaveAttribute('data-page-toolbar-primary');
    await userEvent.click(trigger);
    expect(await screen.findByRole('menu')).toHaveClass('p-1');
    await userEvent.click(
      await screen.findByRole('menuitem', { name: /YouTube Ledger/ })
    );
    expect(onYouTube).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });
});

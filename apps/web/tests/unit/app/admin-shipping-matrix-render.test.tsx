import { focusManager } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  jsonResponse,
  projection,
  pullRequest,
  renderMatrix,
  SHA,
  task,
} from './admin-shipping-matrix-render-fixture';

describe('ShippingMatrix rendering (JOV-6893)', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders live status variants and opens evidence details', async () => {
    const oldTimestamp = new Date(Date.now() - 48 * 60 * 60_000).toISOString();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        projection([
          task(1, { title: 'Failing release', pullRequest: pullRequest() }),
          task(2, {
            title: 'Queued release',
            workflowState: 'merge-queued',
            pullRequest: pullRequest({
              number: 102,
              checks: { rollup: 'success', failing: [] },
              queuePosition: 2,
              queueState: 'AWAITING_CHECKS',
            }),
          }),
          task(3, {
            title: 'Pending release',
            workflowState: 'queued',
            pullRequest: pullRequest({
              number: 103,
              checks: { rollup: 'pending', failing: [] },
            }),
          }),
          task(4, {
            title: 'Merged release',
            workflowState: 'merged',
            pullRequest: pullRequest({
              number: 104,
              checks: { rollup: 'unknown', failing: [] },
            }),
          }),
          task(5, {
            title: 'Stalled retry',
            workflowState: 'retrying',
            updatedAt: oldTimestamp,
          }),
          task(6, {
            title: 'Running without evidence',
            workflowState: 'running',
            linearUrl: null,
          }),
          task(7, { title: 'Blocked release', workflowState: 'blocked' }),
          task(8, {
            title: 'Verified release',
            workflowState: 'production-verified',
            pullRequest: pullRequest({
              number: 108,
              checks: { rollup: 'success', failing: [] },
            }),
          }),
        ])
      )
    );
    const user = userEvent.setup();

    renderMatrix();

    expect(await screen.findByText('Failing release')).toBeInTheDocument();
    expect(
      screen.getByText('8 open · 3 need attention · fresh cache')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Failing — PR Ready, biome +1')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Green')).toHaveLength(2);
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(screen.getAllByText('UNKNOWN')).not.toHaveLength(0);
    expect(screen.getByText('#2 · awaiting checks')).toBeInTheDocument();

    const failingRow = screen.getByTestId('shipping-row-JOV-1');
    await user.click(
      screen.getByRole('button', { name: 'Inspect JOV-1: Failing release' })
    );
    expect(failingRow).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('complementary', { name: 'Work item details' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /#101 on GitHub/ })
    ).toHaveAttribute('href', 'https://github.com/JovieInc/Jovie/pull/101');
    expect(screen.getByRole('link', { name: /JOV-1/ })).toHaveAttribute(
      'href',
      'https://linear.app/jovie/issue/jov-1'
    );
    expect(screen.getByText('typecheck')).toBeInTheDocument();
    expect(screen.getByText(SHA.slice(0, 7))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close details' }));
    expect(
      screen.queryByRole('complementary', { name: 'Work item details' })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'Inspect JOV-6: Running without evidence',
      })
    );
    expect(
      screen.getByText('No external evidence links for this item.')
    ).toBeInTheDocument();
  });

  it('shows 7d stage time above the matrix once the projection loads', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(projection([])));
    renderMatrix();
    const strip = await screen.findByRole('region', {
      name: 'Stage time 7d (p50 / p95)',
    });
    expect(strip).toHaveTextContent('Stage events not published yet');
  });

  it('keeps the table viewport reserved from loading to the empty live state', async () => {
    let resolveFetch: ((value: Response) => void) | undefined;
    fetchMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveFetch = resolve;
      })
    );

    renderMatrix();

    const viewport = screen.getByTestId('shipping-matrix-viewport');
    expect(viewport).toHaveClass('h-64', 'overflow-auto');
    expect(screen.getByText('Loading in-flight work…')).toBeInTheDocument();
    expect(screen.getAllByTestId('matrix-skeleton')).toHaveLength(35);
    expect(screen.getAllByRole('row')).toHaveLength(6);
    expect(screen.queryByText(/UNKNOWN/)).not.toBeInTheDocument();
    await act(async () => {
      resolveFetch?.(jsonResponse(projection([])));
    });
    expect(
      await screen.findByText('No open lane pull requests.')
    ).toBeInTheDocument();
    expect(screen.getByTestId('shipping-matrix-viewport')).toBe(viewport);
    expect(viewport).toHaveClass('h-64', 'overflow-auto');
  });

  it('reports observation errors and refreshes successfully', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(jsonResponse(projection([])));
    const user = userEvent.setup();

    renderMatrix();
    const viewport = screen.getByTestId('shipping-matrix-viewport');

    expect(
      await screen.findByText(
        'Work matrix unavailable. In-flight work is unknown.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('UNKNOWN — observation failed. Refresh to retry.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByText('No open lane pull requests.')
    ).toBeInTheDocument();
    expect(screen.getByTestId('shipping-matrix-viewport')).toBe(viewport);
    expect(viewport).toHaveClass('h-64', 'overflow-auto');
  });

  it('never renders the empty state on a stale cache', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(projection([], { syncState: 'stale' }))
    );

    renderMatrix();

    expect(
      await screen.findAllByText(
        /In-flight work is unknown until the next sync/
      )
    ).not.toHaveLength(0);
    expect(
      screen.queryByText('No open lane pull requests.')
    ).not.toBeInTheDocument();
    // Header and empty table share one freshness decision: never "0 open" on stale.
    expect(screen.queryByText(/0 open/)).not.toBeInTheDocument();
  });

  it('keeps known stale rows labeled stale instead of inventing zero', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        projection(
          [
            task(9, {
              title: 'Cached release',
              pullRequest: pullRequest({
                number: 109,
                checks: { rollup: 'success', failing: [] },
              }),
            }),
          ],
          { syncState: 'stale' }
        )
      )
    );

    renderMatrix();

    expect(
      await screen.findByText(/1 open · 0 need attention · stale cache/)
    ).toBeInTheDocument();
    expect(screen.getByText('Cached release')).toBeInTheDocument();
    expect(
      screen.queryByText('No open lane pull requests.')
    ).not.toBeInTheDocument();
  });

  it('does not invent zero while the cache is still syncing', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(projection([], { syncState: 'syncing' }))
    );

    renderMatrix();

    expect(
      await screen.findAllByText('Syncing in-flight work…')
    ).not.toHaveLength(0);
    expect(screen.queryByText(/0 open/)).not.toBeInTheDocument();
  });

  it('rejects an invalid shipping receipt', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ invalid: true }));

    renderMatrix();

    expect(
      await screen.findByText(
        'Work matrix unavailable. In-flight work is unknown.'
      )
    ).toBeInTheDocument();
  });

  it.each([null, 'not-a-date', '2026-01-01T00:00:00.000Z'])(
    'does not report empty work if the fresh-tagged task deadline is %s',
    async freshnessDeadline => {
      fetchMock.mockResolvedValueOnce(
        jsonResponse(projection([], { freshnessDeadline }))
      );

      renderMatrix();

      expect(
        await screen.findByText(
          'In-flight work is unknown until the next sync.'
        )
      ).toBeInTheDocument();
      expect(screen.getByText(/Shipping cache is stale/)).toBeInTheDocument();
      expect(
        screen.queryByText('No open lane pull requests.')
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/0 open/)).not.toBeInTheDocument();
    }
  );

  it('expires cached counts during a pending refresh and keeps rows on the next expiry', async () => {
    vi.useFakeTimers();
    const observedAt = new Date('2026-12-04T08:43:03.000Z');
    vi.setSystemTime(observedAt);
    let finishRefresh: (value: Response) => void = () => {};

    try {
      fetchMock
        .mockResolvedValueOnce(
          jsonResponse(
            projection([], {
              freshnessDeadline: new Date(
                observedAt.getTime() + 1000
              ).toISOString(),
            })
          )
        )
        .mockReturnValueOnce(
          new Promise(resolve => {
            finishRefresh = resolve;
          })
        );
      renderMatrix();
      await act(() => vi.advanceTimersByTimeAsync(10));
      const viewport = screen.getByTestId('shipping-matrix-viewport');
      expect(
        screen.getByText('0 open · 0 need attention · fresh cache')
      ).toBeInTheDocument();
      expect(
        screen.getByText('No open lane pull requests.')
      ).toBeInTheDocument();

      act(() => {
        fireEvent.resize(globalThis.window);
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

      await act(() => vi.advanceTimersByTimeAsync(990));
      expect(
        screen.getByText('No open lane pull requests.')
      ).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(1));

      expect(screen.getByRole('button', { name: 'Refreshing' })).toBeDisabled();
      expect(
        screen.getByText('In-flight work is unknown until the next sync.')
      ).toBeInTheDocument();
      expect(screen.getByText(/Shipping cache is stale/)).toBeInTheDocument();
      expect(
        screen.queryByText('No open lane pull requests.')
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/0 open/)).not.toBeInTheDocument();

      await act(async () => {
        finishRefresh(
          jsonResponse(
            projection([task(11, { title: 'Cached release' })], {
              freshnessDeadline: new Date(Date.now() + 500).toISOString(),
            })
          )
        );
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(
        screen.getByText('1 open · 0 need attention · fresh cache')
      ).toBeInTheDocument();

      const row = screen.getByTestId('shipping-row-JOV-11');
      await act(() => vi.advanceTimersByTimeAsync(491));
      expect(
        screen.getByText('1 open · 0 need attention · stale cache')
      ).toBeInTheDocument();
      expect(screen.getByTestId('shipping-row-JOV-11')).toBe(row);
      expect(screen.getByTestId('shipping-matrix-viewport')).toBe(viewport);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      cleanup();
      focusManager.setFocused(undefined);
      vi.useRealTimers();
    }
  });
});

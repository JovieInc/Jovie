import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HeaderSearchAdapter } from '@/contexts/HeaderActionsContext';
import { segmentedAccessibleName } from '@/tests/utils/accessible-name';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { HeaderSearchSurface } from './HeaderSearchSurface';
import type { SearchableRelease } from './header-search-results';

function createAdapter(
  overrides: Partial<HeaderSearchAdapter> = {}
): HeaderSearchAdapter {
  return {
    key: 'releases',
    pills: [],
    onPillsChange: vi.fn(),
    artistOptions: ['Frank Ocean'],
    titleOptions: ['Pyramids'],
    albumOptions: ['Channel Orange'],
    totalCount: 12,
    visibleCount: 8,
    triggerLabel: 'Search Releases',
    ...overrides,
  };
}

describe('HeaderSearchSurface', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the closed trigger on the compact header height', () => {
    render(
      <HeaderSearchSurface
        adapter={createAdapter()}
        isOpen={false}
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const trigger = screen.getByRole('button', { name: 'Search' });
    expect(trigger.className).toContain('h-7');
    expect(trigger.className).toContain('min-h-7');
    expect(trigger.className).toContain('justify-start');
    expect(trigger.className).toContain('text-left');
    expect(trigger.className).toContain('duration-subtle');
    expect(trigger.className).toContain('ease-subtle');
    expect(trigger.className).not.toContain('duration-cinematic');
  });

  it('keeps hover chrome and keyboard focus rings inset so the compact trigger does not clip', () => {
    render(
      <HeaderSearchSurface
        adapter={createAdapter()}
        isOpen={false}
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const trigger = screen.getByRole('button', { name: 'Search' });
    expect(trigger).toHaveClass(
      'hover:border-default',
      'hover:bg-surface-1',
      'hover:text-primary-token',
      'focus-visible:ring-inset',
      'focus-ring-themed',
      'rounded-full'
    );
    expect(trigger.className).not.toContain('overflow-hidden');

    const shortcut = trigger.querySelector('kbd');
    expect(shortcut).not.toBeNull();
    expect(shortcut).toHaveTextContent('/');
    expect(shortcut).toHaveClass('hidden', 'sm:inline', 'text-tertiary-token');
  });

  it('keeps the open search surface on the same compact header height', () => {
    const { container } = render(
      <HeaderSearchSurface
        adapter={createAdapter()}
        isOpen
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const surface = container.firstElementChild;
    expect(surface?.className).toContain('h-7');
    expect(surface?.className).toContain('min-h-7');
    expect(surface?.className).toContain('items-center');
    expect(surface?.className).toContain('justify-start');
    expect(surface?.className).toContain('text-left');
    expect(surface?.className).toContain('w-[13.5rem]');
    expect(surface?.className).toContain('sm:w-55');
    expect(surface?.className).toContain('lg:w-65');
    expect(
      screen.getByRole('combobox', { name: 'Search Jovie' })
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Filter Current View' })
    ).toBeVisible();
  });

  it('reserves the same width before and after activation', () => {
    const props = {
      adapter: createAdapter(),
      onOpen: vi.fn(),
      onClose: vi.fn(),
    };
    const { rerender } = render(
      <HeaderSearchSurface {...props} isOpen={false} />
    );

    const trigger = screen.getByRole('button', { name: 'Search' });
    expect(trigger).toHaveClass('w-[13.5rem]', 'sm:w-55', 'lg:w-65');

    rerender(<HeaderSearchSurface {...props} isOpen />);

    const field = screen.getByRole('combobox', { name: 'Search Jovie' });
    expect(
      field.closest("[data-component='composite-field']")?.parentElement
        ?.parentElement
    ).toHaveClass('w-[13.5rem]', 'sm:w-55', 'lg:w-65');
  });

  it('keeps search feedback on focus but reserves the ring for keyboard focus', async () => {
    const { container } = render(
      <HeaderSearchSurface isOpen onOpen={vi.fn()} onClose={vi.fn()} />
    );

    const input = screen.getByRole('combobox', { name: 'Search Jovie' });
    await waitFor(() => expect(input).toHaveFocus());

    // The field frame is the canonical CompositeField: its shell surface owns
    // the focus-within border and fill, and its ring follows the pill radius
    // on keyboard focus only.
    const frame = input.closest("[data-component='composite-field']");
    expect(frame).not.toBeNull();
    expect(frame).toHaveAttribute('data-surface', 'shell');
    expect(frame).toHaveAttribute('data-shape', 'pill');
    expect(frame).toContainElement(
      screen.getByRole('button', { name: 'Close Search' })
    );
    expect(input).toHaveAttribute('data-host-drawn');
    expect(input.className).not.toContain('outline-none');
    expect(container.firstElementChild?.className).not.toContain(
      'focus-within:ring-'
    );
  });

  it('keeps contextual pill filters available inside the shared surface', () => {
    render(
      <HeaderSearchSurface
        adapter={createAdapter()}
        isOpen
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Filter Current View' })
    );

    const filterInput = screen.getByLabelText('Filter Search Releases');
    expect(filterInput).toBeVisible();
    const frames = document.querySelectorAll(
      "[data-component='composite-field']"
    );
    expect(frames).toHaveLength(1);
    expect(frames[0]).toContainElement(filterInput);
    expect(frames[0]).toHaveAttribute('data-surface', 'shell');
  });

  it('renders typed groups with deterministic links and keyboard selection', () => {
    const onPillsChange = vi.fn();
    render(
      <HeaderSearchSurface
        adapter={createAdapter({
          artistOptions: ['Midnight Artist'],
          onPillsChange,
        })}
        catalog={{
          conversations: [
            {
              id: 'thread-1',
              title: 'Midnight rollout',
              createdAt: '2026-07-01T00:00:00.000Z',
              updatedAt: '2026-07-02T00:00:00.000Z',
            },
          ],
          profiles: [
            {
              id: 'profile-1',
              displayName: 'Midnight Artist',
              username: 'midnight-artist',
              usernameNormalized: 'midnight-artist',
              provider: 'spotify',
            },
          ],
          releases: [
            {
              id: 'release-1',
              title: 'Midnight Drive',
              artistNames: ['Midnight Artist'],
              smartLinkPath: '/midnight-artist/midnight-drive',
              provider: 'spotify',
            },
          ],
        }}
        isOpen
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const input = screen.getByRole('combobox', { name: 'Search Jovie' });
    fireEvent.change(input, { target: { value: 'midnight' } });

    expect(screen.getByText('Threads')).toBeVisible();
    expect(screen.getByText('Entities')).toBeVisible();
    expect(screen.getByText('Work')).toBeVisible();
    expect(screen.getByText('Current view')).toBeVisible();
    expect(screen.getByRole('group', { name: 'Threads' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Entities' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Work' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Current View' })).toBeVisible();
    for (const heading of [
      screen.getByText('Threads'),
      screen.getByText('Entities'),
      screen.getByText('Work'),
      screen.getByText('Current view'),
    ]) {
      expect(heading.className).not.toContain('uppercase');
      expect(heading.className).not.toContain('tracking-wide');
    }
    const options = screen.getAllByRole('option');
    expect(
      options
        .filter(option => option.hasAttribute('href'))
        .map(option => option.getAttribute('href'))
    ).toEqual([
      '/app/chat/thread-1',
      '/midnight-artist',
      '/midnight-artist/midnight-drive',
    ]);
    expect(options[0]).toHaveClass(
      'system-b-table-row-shell',
      'system-b-table-row-selected'
    );
    expect(options[0]).not.toHaveClass('rounded-lg');
    expect(
      options[0]?.querySelector('[data-header-search-result-icon]')
    ).toHaveClass('size-7');
    expect(
      options[0]?.querySelector('[data-header-search-result-icon]')
    ).not.toHaveClass('bg-surface-1');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(options[2]).toHaveClass('system-b-table-row-shell', 'min-h-10');
    const filterSuggestion = screen.getByRole('option', {
      name: segmentedAccessibleName('Midnight Artist', 'Filter by artist'),
    });
    expect(filterSuggestion).toHaveClass(
      'system-b-table-row-shell',
      'min-h-10'
    );

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    const selectedLink = options[1] as HTMLAnchorElement;
    const activateSelectedLink = vi
      .spyOn(selectedLink, 'click')
      .mockImplementation(() => {});
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(activateSelectedLink).toHaveBeenCalledTimes(1);
    expect(selectedLink).toHaveAttribute('href', '/midnight-artist');
    activateSelectedLink.mockRestore();

    fireEvent.click(filterSuggestion);
    expect(onPillsChange).toHaveBeenCalledWith([
      expect.objectContaining({
        field: 'artist',
        op: 'is',
        values: ['Midnight Artist'],
      }),
    ]);
  });

  it('uses the banned-icon-safe Layers glyph for a release with no known provider', () => {
    render(
      <HeaderSearchSurface
        adapter={createAdapter()}
        catalog={{
          conversations: [],
          profiles: [],
          releases: [
            {
              id: 'release-unknown-provider',
              title: 'Unmastered Draft',
              artistNames: ['Midnight Artist'],
              smartLinkPath: '/midnight-artist/unmastered-draft',
            },
          ],
        }}
        isOpen
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Search Jovie' }), {
      target: { value: 'unmastered' },
    });

    const icon = screen
      .getByRole('option', { name: /Unmastered Draft/ })
      .querySelector('[data-header-search-result-icon] svg');
    expect(icon).toHaveClass('lucide-layers');
    expect(icon).not.toHaveClass('lucide-disc-3');
  });

  it('keeps the active result identity stable as slower groups arrive and falls back only when it disappears', () => {
    const onClose = vi.fn();
    const props = {
      isOpen: true,
      onOpen: vi.fn(),
      onClose,
    };
    const soberRelease = {
      id: 'release-sober',
      title: 'Sober',
      artistNames: ['Frank Ocean'],
      smartLinkPath: '/frank-ocean/sober',
    };
    const { rerender } = render(
      <HeaderSearchSurface
        {...props}
        catalog={{ conversations: [], profiles: [], releases: [soberRelease] }}
      />
    );

    const input = screen.getByRole('combobox', { name: 'Search Jovie' });
    fireEvent.change(input, { target: { value: 'sober' } });
    const releaseOption = screen.getByRole('option', {
      name: segmentedAccessibleName('Sober', 'Frank Ocean'),
    });
    expect(releaseOption).toHaveAttribute('aria-selected', 'true');

    rerender(
      <HeaderSearchSurface
        {...props}
        catalog={{
          conversations: [],
          profiles: [
            {
              id: 'gracia-soberana',
              displayName: 'Gracia Soberana Música',
              username: 'gracia-soberana',
              usernameNormalized: 'gracia-soberana',
            },
          ],
          releases: [soberRelease],
        }}
      />
    );

    const stableReleaseOption = screen.getByRole('option', {
      name: segmentedAccessibleName('Sober', 'Frank Ocean'),
    });
    expect(stableReleaseOption).toHaveAttribute('aria-selected', 'true');
    const activateRelease = vi
      .spyOn(stableReleaseOption as HTMLAnchorElement, 'click')
      .mockImplementation(() => {});
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(activateRelease).toHaveBeenCalledTimes(1);
    activateRelease.mockRestore();

    rerender(
      <HeaderSearchSurface
        {...props}
        catalog={{
          conversations: [],
          profiles: [
            {
              id: 'gracia-soberana',
              displayName: 'Gracia Soberana Música',
              username: 'gracia-soberana',
              usernameNormalized: 'gracia-soberana',
            },
          ],
          releases: [],
        }}
      />
    );

    expect(
      screen.getByRole('option', { name: /Gracia Soberana Música/ })
    ).toHaveAttribute('aria-selected', 'true');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes from Escape without rendering a modal surface', () => {
    const onClose = vi.fn();
    render(<HeaderSearchSurface isOpen onOpen={vi.fn()} onClose={onClose} />);

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search Jovie' }), {
      key: 'Escape',
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('debounces library search and aborts superseded requests', async () => {
    vi.useFakeTimers();
    const pending: Array<{
      readonly query: string;
      readonly signal: AbortSignal;
      readonly resolve: (releases: readonly SearchableRelease[]) => void;
    }> = [];
    const searchLibraryAssets = vi.fn(
      (query: string, signal: AbortSignal) =>
        new Promise<readonly SearchableRelease[]>(resolve => {
          pending.push({ query, signal, resolve });
        })
    );
    render(
      <HeaderSearchSurface
        isOpen
        onOpen={vi.fn()}
        onClose={vi.fn()}
        searchLibraryAssets={searchLibraryAssets}
      />
    );

    const input = screen.getByRole('combobox', { name: 'Search Jovie' });
    fireEvent.change(input, { target: { value: 'm' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(searchLibraryAssets).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'mi' } });
    await act(() => vi.advanceTimersByTimeAsync(249));
    expect(searchLibraryAssets).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(searchLibraryAssets).toHaveBeenCalledTimes(1);
    expect(pending[0]?.query).toBe('mi');
    expect(pending[0]?.signal.aborted).toBe(false);

    fireEvent.change(input, { target: { value: 'mid' } });
    expect(pending[0]?.signal.aborted).toBe(true);
    pending[0]?.resolve([
      {
        id: 'stale-release',
        title: 'Stale Result',
        artistNames: ['Old Artist'],
        smartLinkPath: '/old/stale-result',
      },
    ]);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.queryByText('Stale Result')).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(searchLibraryAssets).toHaveBeenCalledTimes(2);
    pending[1]?.resolve([
      {
        id: 'fresh-release',
        title: 'Midnight Drive',
        artistNames: ['Midnight Artist'],
        smartLinkPath: '/midnight-artist/midnight-drive',
      },
    ]);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(screen.getByText('Midnight Drive')).toBeVisible();
  });

  it('invalidates remote release results when the active profile changes', async () => {
    vi.useFakeTimers();
    const pending: Array<{
      readonly signal: AbortSignal;
      readonly resolve: (releases: readonly SearchableRelease[]) => void;
    }> = [];
    const searchLibraryAssets = vi.fn(
      (_query: string, signal: AbortSignal) =>
        new Promise<readonly SearchableRelease[]>(resolve => {
          pending.push({ signal, resolve });
        })
    );
    const props = {
      isOpen: true,
      onOpen: vi.fn(),
      onClose: vi.fn(),
      searchLibraryAssets,
    };
    const { rerender } = render(
      <HeaderSearchSurface {...props} remoteSearchScopeKey='profile-a' />
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Search Jovie' }), {
      target: { value: 'midnight' },
    });
    await act(() => vi.advanceTimersByTimeAsync(250));
    pending[0]?.resolve([
      {
        id: 'profile-a-release',
        title: 'Midnight Profile A',
        artistNames: ['Profile A'],
        smartLinkPath: '/profile-a/release',
      },
    ]);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('Midnight Profile A')).toBeVisible();

    rerender(
      <HeaderSearchSurface {...props} remoteSearchScopeKey='profile-b' />
    );
    expect(screen.queryByText('Midnight Profile A')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');

    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(searchLibraryAssets).toHaveBeenCalledTimes(2);
    pending[1]?.resolve([
      {
        id: 'profile-b-release',
        title: 'Midnight Profile B',
        artistNames: ['Profile B'],
        smartLinkPath: '/profile-b/release',
      },
    ]);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(screen.getByText('Midnight Profile B')).toBeVisible();
    expect(screen.queryByText('Midnight Profile A')).not.toBeInTheDocument();
  });

  it('renders stable loading, empty, and error feedback', async () => {
    vi.useFakeTimers();
    const searchLibraryAssets = vi
      .fn<
        (query: string, signal: AbortSignal) => Promise<SearchableRelease[]>
      >()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('network unavailable'));
    render(
      <HeaderSearchSurface
        isOpen
        onOpen={vi.fn()}
        onClose={vi.fn()}
        searchLibraryAssets={searchLibraryAssets}
      />
    );

    const input = screen.getByRole('combobox', { name: 'Search Jovie' });
    fireEvent.change(input, { target: { value: 'empty' } });
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');
    // The loading / empty / error states render only a `role="status"`
    // row: the popup must not claim `role="listbox"` until it holds at
    // least one option (axe aria-required-children).
    expect(screen.queryByRole('listbox')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(250));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('status')).toHaveTextContent('No matching results');
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.change(input, { target: { value: 'error' } });
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');
    await act(() => vi.advanceTimersByTimeAsync(250));
    await act(() => vi.advanceTimersByTimeAsync(0));
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Search unavailable');
    expect(status).toHaveClass('system-b-table-row-shell', 'min-h-10');
  });
});

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CmdKPalette } from './CmdKPalette';

/**
 * Layout contract for the palette results column. The pixel geometry lives in
 * `tests/e2e/cmdk-palette.spec.ts`; this pins the parts a jsdom layout can see:
 * the live region never reserves an idle band, and the list carries the shared
 * design-system scroll-edge contract.
 */

const mocks = vi.hoisted(() => ({
  releases: {
    data: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/lib/queries/useReleasesQuery', () => ({
  useReleasesQuery: () => mocks.releases,
}));
vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: [],
    state: 'idle',
    error: null,
    query: '',
    isPending: false,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
  }),
}));
vi.mock('@/lib/queries/useChatCapabilitiesQuery', () => ({
  useChatCapabilitiesQuery: () => ({ data: undefined }),
}));

function renderPalette() {
  render(<CmdKPalette profileId='profile-1' open onOpenChange={vi.fn()} />);
  return screen.getByRole('listbox', { name: 'Command Palette Results' });
}

describe('CmdKPalette layout contract', () => {
  beforeEach(() => {
    mocks.releases.data = [];
    mocks.releases.isLoading = false;
    mocks.releases.isFetching = false;
    mocks.releases.isError = false;
  });

  it('reserves no idle band above the first group', () => {
    const results = renderPalette();
    const status = results.previousElementSibling as HTMLElement;

    expect(status).toHaveAttribute('role', 'status');
    // Mounted for announcements, collapsed so the first heading sits on the
    // group rhythm instead of under a 40px dead band.
    expect(status).toHaveAttribute('data-idle', 'true');
    expect(status).toHaveClass('h-0');
    expect(status).not.toHaveClass('h-10');
  });

  it('wires the shared scroll-edge contract into the results list', () => {
    const results = renderPalette();

    // Same fade contract as MenuScrollBody, so focused rows clear the edge.
    expect(results.style.scrollPaddingBlock).toBe('1.5rem');
    // Nothing scrolls in a zero-height layout, so no mask is applied; the
    // clipped case is covered by the cmdk-palette geometry spec.
    expect(results.style.maskImage).toBe('');
    expect(results).not.toHaveAttribute('data-fade-bottom');
  });

  it('keeps the band only while a search state needs announcing', () => {
    mocks.releases.isLoading = true;
    const results = renderPalette();
    const status = results.previousElementSibling as HTMLElement;

    expect(status).not.toHaveAttribute('data-idle');
    expect(status).toHaveClass('h-10');
    expect(status).toHaveTextContent('Loading results…');
  });
});

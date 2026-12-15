import { fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LIBRARY_WORK_FIXTURE_ASSETS,
  LIBRARY_WORK_FIXTURE_SMART_LINK,
  LibraryWorkRenderFixture,
} from './LibraryWorkRenderFixture';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/renders/surfaces/library-work',
}));

// The Next app-router adapter needs a mounted router; the plain React
// adapter keeps ?q= in window.history the same way.
vi.mock('@/components/providers/NuqsProvider', async () => {
  const { NuqsAdapter } = await import('nuqs/adapters/react');
  return { NuqsProvider: NuqsAdapter };
});

Element.prototype.scrollIntoView = vi.fn();

const WORK_TITLES = [
  'Take Me Over',
  'Night Drive',
  'Summer Lights',
  'Take Me Over Tee',
  'Night Drive (Official Video)',
  'Night Drive script',
];
const DEAD_END = /unavailable|not available|coming soon/i;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Work render fixture for PR visual capture', () => {
  it('feeds the Work page a release, merch and video row', () => {
    expect(LIBRARY_WORK_FIXTURE_ASSETS.map(asset => asset.title)).toEqual(
      WORK_TITLES
    );
    expect(
      LIBRARY_WORK_FIXTURE_ASSETS.map(asset => asset.itemKind ?? 'release')
    ).toEqual(['release', 'release', 'release', 'merch', 'video', 'document']);
  });

  it('exposes the capture target only when the first right-click opens Share', async () => {
    const container = document.createElement('div');
    container.innerHTML = renderToString(<LibraryWorkRenderFixture />);
    expect(container).toHaveTextContent('Take Me Over');
    const marker = 'library-work-render-fixture';
    expect(within(container).queryByTestId(marker)).toBeNull();

    document.body.appendChild(container);
    render(<LibraryWorkRenderFixture />, { container, hydrate: true });
    const fixture = within(container).getByTestId(marker);
    fireEvent.contextMenu(within(fixture).getByText('Take Me Over'));
    expect(
      await screen.findByRole('menuitem', { name: 'Share', exact: true })
    ).toBeVisible();
  });

  it('forwards grid context actions to the document card without opening it', async () => {
    render(<LibraryWorkRenderFixture />);
    fireEvent.click(screen.getByRole('radio', { name: 'Grid View' }));
    fireEvent.contextMenu(
      screen.getByRole('button', { name: 'View Night Drive script' })
    );
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeVisible();
    expect(
      screen.queryByRole('menuitem', { name: 'Archive' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Visibility' })
    ).not.toBeInTheDocument();
  });

  it('opens a private script in Work without replacing the mixed catalog', () => {
    render(<LibraryWorkRenderFixture />);
    expect(
      within(screen.getByTestId('library-surface')).getByLabelText(
        'Script · Needs review'
      )
    ).toBeVisible();
    fireEvent.click(screen.getByText('Night Drive script'));
    const inspector = within(
      screen.getByTestId('library-work-render-inspector')
    );
    expect(inspector.getByText(/Streetlights pass over/)).toBeVisible();
    expect(
      inspector.getByRole('link', { name: 'Open Full View' })
    ).toHaveAttribute(
      'href',
      '/app/library?document=11111111-1111-4111-8111-111111111111'
    );
    expect(screen.getByText('Night Drive (Official Video)')).toBeVisible();
    expect(screen.queryByText(/open document/i)).not.toBeInTheDocument();
    expect(
      inspector.queryByTestId('work-inspector-share')
    ).not.toBeInTheDocument();
  });

  it('renders the real Work toolbar and every row without a request', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LibraryWorkRenderFixture />);
    const fixture = screen.getByTestId('library-work-render-fixture');
    const surface = within(fixture).getByTestId('library-surface');
    expect(surface).toHaveAttribute('aria-label', 'Work');
    expect(
      within(surface).getByTestId('library-stage-tabs')
    ).toBeInTheDocument();
    expect(
      within(surface).getByTestId('library-view-mode-slider')
    ).toBeInTheDocument();
    expect(
      within(surface).getByRole('searchbox', { name: 'Search Work' })
    ).toHaveValue('');
    for (const title of WORK_TITLES)
      expect(
        within(surface).getAllByText(title, { exact: true }).length
      ).toBeGreaterThan(0);
    expect(fixture.textContent).not.toMatch(DEAD_END);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('links every release to a page the capture build serves', () => {
    // A production build prefetches the inspector's Open link; a made-up
    // smart link 404s and fails the capture.
    const releases = LIBRARY_WORK_FIXTURE_ASSETS.filter(
      asset => (asset.itemKind ?? 'release') === 'release'
    );
    expect(releases).toHaveLength(3);
    for (const release of releases)
      expect(release.smartLinkPath).toBe(LIBRARY_WORK_FIXTURE_SMART_LINK);
  });

  it('opens the real inspector Files tab for a release without a request', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LibraryWorkRenderFixture />);
    const surface = screen.getByTestId('library-surface');
    fireEvent.click(
      within(surface).getAllByText('Take Me Over', { exact: true })[0]
    );
    const inspector = screen.getByTestId('library-work-render-inspector');
    expect(
      within(inspector).getByTestId('library-asset-entity-header')
    ).toHaveTextContent('Take Me Over');
    fireEvent.click(within(inspector).getByRole('tab', { name: 'Files' }));
    expect(
      within(inspector).getByTestId('library-files-panel')
    ).toBeInTheDocument();
    const versions = within(inspector).getByTestId('library-file-versions');
    expect(versions).toHaveTextContent('v3 · Master');
    expect(versions).toHaveTextContent('v2 · Mix');
    expect(versions).toHaveTextContent('v1 · Mix');
    expect(versions).toHaveTextContent('Drums');
    expect(versions).toHaveTextContent('Vocals');
    expect(inspector.textContent).not.toMatch(DEAD_END);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

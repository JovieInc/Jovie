import { fileURLToPath } from 'node:url';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { isValidElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MarketingLayout from '@/app/(marketing)/layout';
import { ClientProviders } from '@/components/providers/ClientProviders';
import { AppRenderSurface } from '@/lib/screen-cert/AppRenderSurface';
import { APP_RENDER_SURFACE_IDS } from '@/lib/screen-cert/app-render-surfaces';
import SurfaceRenderPage from './page';

const guard = vi.hoisted(() => ({ enabled: true }));
const scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(
  Element.prototype,
  'scrollIntoView'
);
vi.mock('@/lib/render-fixture-policy', () => ({
  isRenderFixtureEnabled: () => guard.enabled,
  RENDER_FIXTURE_METADATA: { robots: { index: false, follow: false } },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/renders/surfaces/library-work',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/components/providers/NuqsProvider', async () => {
  const { NuqsAdapter } = await import('nuqs/adapters/react');
  return { NuqsProvider: NuqsAdapter };
});
vi.mock('@/lib/content-records/site-chrome.server', async () => {
  const { DEFAULT_SITE_CHROME, toResolvedSiteChrome } = await import(
    '@/lib/content-records/site-chrome'
  );
  return {
    getSiteChrome: async () => toResolvedSiteChrome(DEFAULT_SITE_CHROME),
  };
});

/** Resolve the real server layout, including the route group's inherited chrome. */
async function renderSurface(surface: string) {
  const page = await SurfaceRenderPage({
    params: Promise.resolve({ surface }),
    searchParams: Promise.resolve({}),
  });
  const content =
    isValidElement<{ children: ReactNode }>(page) &&
    page.type === MarketingLayout
      ? await MarketingLayout(page.props)
      : page;
  const inheritsMarketingLayout = fileURLToPath(import.meta.url).includes(
    '/(marketing)/'
  );
  const view = render(
    inheritsMarketingLayout
      ? await MarketingLayout({ children: content })
      : content
  );
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  return view;
}

describe('render surface shell composition', () => {
  beforeEach(() => {
    guard.enabled = true;
    vi.setSystemTime(new Date('2026-12-06T12:00:00.000Z'));
    vi.stubGlobal(
      'requestIdleCallback',
      vi.fn(() => 1)
    );
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (scrollIntoViewDescriptor) {
      Object.defineProperty(
        Element.prototype,
        'scrollIntoView',
        scrollIntoViewDescriptor
      );
    } else {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('renders the real Work table and Files inspector without public marketing chrome', async () => {
    await renderSurface('library-work');
    const surface = await screen.findByTestId('library-surface');
    fireEvent.click(
      within(surface).getAllByText('Take Me Over', { exact: true })[0]
    );
    const inspector = screen.getByTestId('library-work-render-inspector');
    fireEvent.click(within(inspector).getByRole('tab', { name: 'Files' }));
    expect(
      within(inspector).getByTestId('library-files-panel')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('header-nav')).not.toBeInTheDocument();
    expect(screen.queryByTestId('marketing-footer')).not.toBeInTheDocument();
    expect(document.querySelector('[data-public-page-shell]')).toBeNull();
  });

  it('opens the real document history and restores a revision through the editor', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          revisions: [
            {
              revision: 1,
              title: 'First announcement',
              authorKind: 'creator',
              createdAt: '2026-11-29T14:00:00.000Z',
            },
          ],
          nextBefore: null,
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          revision: 3,
          title: 'First announcement',
          kind: 'idea',
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
          plainText: '',
        })
      )
      .mockResolvedValueOnce(
        Response.json({ revisions: [], nextBefore: null })
      );
    vi.stubGlobal('fetch', fetch);
    await renderSurface('library-document-history');
    fireEvent.pointerDown(
      await screen.findByRole('button', { name: 'More actions' }),
      { button: 0, ctrlKey: false }
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Version History' })
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Restore version 1' })
    );
    await screen.findByText('Saved as a new revision');
    expect(fetch).toHaveBeenCalledWith(
      '/api/library/documents/11111111-1111-4111-8111-111111111111/history',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ expectedRevision: 2, restoreRevision: 1 }),
      })
    );
  });

  it('renders a pinned Voice and brand row on the Library documents capture', async () => {
    await renderSurface('library-documents');
    const fixture = await screen.findByTestId(
      'library-documents-render-fixture'
    );
    const buttons = within(fixture).getAllByRole('button');
    const pinned = within(fixture).getByRole('button', {
      name: 'Voice and brand, pinned',
    });
    const draft = within(fixture).getByRole('button', {
      name: /Release notes/,
    });
    expect(buttons.indexOf(pinned)).toBeLessThan(buttons.indexOf(draft));
  });

  it('renders the actual Approved Photos grid for desktop and phone captures', async () => {
    await renderSurface('library-approved-photos');
    expect(
      await screen.findByRole('heading', { name: 'Approved Photos' })
    ).toBeInTheDocument();
    const images = screen.getAllByRole('img', { name: /Edited photo from/ });
    expect(images).toHaveLength(4);
    expect(images[0]).toHaveAttribute(
      'src',
      '/img/demo-artists/ivo-lindqvist/first-frost.webp'
    );
  });

  it('preserves the actual public header and footer for a marketing surface', async () => {
    await renderSurface('notification');
    expect(screen.getByTestId('marketing-surface-render')).toBeInTheDocument();
    expect(screen.getAllByTestId('header-nav')).toHaveLength(1);
    expect(screen.getAllByTestId('marketing-footer')).toHaveLength(1);
    expect(document.querySelectorAll('[data-public-page-shell]')).toHaveLength(
      1
    );
  });

  it.each(APP_RENDER_SURFACE_IDS)(
    'gives the registered app fixture %s signed-out providers without public chrome',
    async surface => {
      const page = await SurfaceRenderPage({
        params: Promise.resolve({ surface }),
        searchParams: Promise.resolve({}),
      });
      expect(page.type).toBe(ClientProviders);
      expect(page.props.forceSignedOutDefaults).toBe(true);
      expect(page.props.children.type).toBe(AppRenderSurface);
      expect(page.props.children.props.surfaceId).toBe(surface);
    }
  );

  it.each(['library-work', 'notification'])(
    'keeps the existing fixture admission guard for %s',
    async surface => {
      guard.enabled = false;
      await expect(renderSurface(surface)).rejects.toThrow('NEXT_NOT_FOUND');
    }
  );

  it('rejects an unregistered surface', async () => {
    await expect(renderSurface('unregistered-surface')).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GET as redirectLegacyLink } from '@/app/drop/[token]/route';
import LibrarySharePage, { generateMetadata } from '@/app/launch/[token]/page';
import { FOUNDER_DEMO_PERSONA } from '@/lib/demo-personas';
import { hasLibraryShareDropAccess } from '@/lib/library-share/access';
import { buildLibraryShareDropPublicView } from '@/lib/library-share/service';
import { LibraryShareDropSurface } from './LibraryShareDropSurface';
import { WEB171_DROP_VIEW } from './LibraryShareDropSurface.stories';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => {
    throw new Error('Not found');
  },
}));

vi.mock('@/lib/library-share/access', () => ({
  hasLibraryShareDropAccess: vi.fn(),
}));
vi.mock('@/lib/library-share/service', () => ({
  buildLibraryShareDropPublicView: vi.fn(),
}));

describe('web-171 library share drop source contract', () => {
  it('uses launch metadata and returns a 404 for an unknown token', async () => {
    vi.mocked(buildLibraryShareDropPublicView).mockResolvedValueOnce(null);
    const props = { params: Promise.resolve({ token: 'unknown' }) };

    await expect(generateMetadata(props)).resolves.toMatchObject({
      title: 'Launch link not found · Jovie',
      robots: { index: false, follow: false },
    });

    vi.mocked(buildLibraryShareDropPublicView).mockResolvedValueOnce(null);
    await expect(LibrarySharePage(props)).rejects.toThrow('Not found');
  });

  it('keeps launch previews private and uses release metadata', async () => {
    const view = { ...WEB171_DROP_VIEW, message: null };
    vi.mocked(buildLibraryShareDropPublicView).mockResolvedValueOnce(view);
    const title = `${view.title} · ${view.artistName} · Jovie`;
    const description = `Curated release assets from ${view.artistName}, shared via Jovie.`;

    await expect(
      generateMetadata({ params: Promise.resolve({ token: view.token }) })
    ).resolves.toMatchObject({
      title,
      description,
      robots: { index: false, follow: false },
      openGraph: { title, description },
      twitter: { title, description },
    });
  });

  it('checks existing passphrase access for the same token on the launch route', async () => {
    const view = { ...WEB171_DROP_VIEW, requiresPassphrase: true };
    vi.mocked(buildLibraryShareDropPublicView).mockResolvedValueOnce(view);
    vi.mocked(hasLibraryShareDropAccess).mockResolvedValueOnce(false);

    await LibrarySharePage({ params: Promise.resolve({ token: view.token }) });

    expect(hasLibraryShareDropAccess).toHaveBeenCalledWith(view.token);
  });

  it('derives its visible asset from the checked-in founder release', () => {
    const release = FOUNDER_DEMO_PERSONA.releases[0];
    const artist = FOUNDER_DEMO_PERSONA.profile;

    expect(WEB171_DROP_VIEW).toMatchObject({
      title: release.title,
      artistName: artist.displayName,
      artistHandle: artist.handle,
      requiresPassphrase: false,
      isExpired: false,
    });
    expect(WEB171_DROP_VIEW.assets).toEqual([
      expect.objectContaining({
        id: release.id,
        releaseId: release.id,
        title: release.title,
        artworkUrl: release.artworkUrl,
        smartLinkPath: `/${artist.handle}/${release.slug}`,
      }),
    ]);
  });

  it('names an expired share a link, never a drop', () => {
    render(
      <LibraryShareDropSurface
        view={{ ...WEB171_DROP_VIEW, isExpired: true }}
        initialUnlocked
      />
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'This Link Has Expired' })
    ).toBeVisible();
    expect(screen.getByTestId('library-share-expired')).not.toHaveTextContent(
      /\bdrop\b/i
    );
  });

  it('renders the exact production unlocked body', () => {
    render(<LibraryShareDropSurface view={WEB171_DROP_VIEW} initialUnlocked />);

    expect(screen.getByTestId('library-share-drop-surface')).toBeVisible();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: WEB171_DROP_VIEW.title,
      })
    ).toBeVisible();
    expect(screen.getByTestId('library-share-drop-header')).toHaveTextContent(
      WEB171_DROP_VIEW.artistName
    );
  });

  it('renders smart-link and preview actions with canonical target geometry', () => {
    const asset = WEB171_DROP_VIEW.assets[0];

    render(
      <LibraryShareDropSurface
        view={{
          ...WEB171_DROP_VIEW,
          downloadsEnabled: true,
          assets: [
            {
              ...asset,
              includePreview: true,
              previewUrl: 'https://cdn.example.test/preview.mp3',
            },
          ],
        }}
        initialUnlocked
      />
    );

    for (const label of ['Open smart link', 'Download preview']) {
      const action = screen.getByRole('link', { name: label });
      expect(action).toHaveClass(
        'h-auto',
        'min-h-7',
        'before:h-full',
        'before:min-h-11',
        'before:min-w-11'
      );
      for (const fixedHeight of [
        'h-7',
        'h-11',
        'h-11!',
        'h-12',
        'before:h-11',
      ]) {
        expect(action).not.toHaveClass(fixedHeight);
      }
    }
  });

  it('permanently redirects previously shared links to the launch route', async () => {
    const token = 'aBc123_-';
    const response = await redirectLegacyLink(
      new Request(`https://jov.ie/drop/${token}?utm_source=share`),
      { params: Promise.resolve({ token }) }
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(
      `https://jov.ie/launch/${token}?utm_source=share`
    );
  });

  it('keeps token lookup and passphrase access in the server route', () => {
    const route = readFileSync(
      resolve(process.cwd(), 'app/launch/[token]/page.tsx'),
      'utf8'
    );
    const story = readFileSync(
      resolve(
        process.cwd(),
        'components/features/library-share/LibraryShareDropSurface.stories.tsx'
      ),
      'utf8'
    );

    expect(route).toContain('buildLibraryShareDropPublicView(token)');
    expect(route).toContain('hasLibraryShareDropAccess(token)');
    expect(route).toContain('<LibraryShareDropSurface');
    expect(story).toContain('component: LibraryShareDropSurface');
    expect(story).toContain("registryId: 'web-171-launch--[token]'");
    expect(story).toContain("route: '/launch/[token]'");
    expect(story).toContain('FOUNDER_DEMO_PERSONA.releases[0]');
    expect(story).toContain("token: 'drop-token'");
    expect(story).not.toContain('passphrase:');
  });

  it('uses canonical accessible actions and prioritizes only first artwork', () => {
    const card = readFileSync(
      resolve(
        process.cwd(),
        'components/features/library-share/LibraryShareAssetCard.tsx'
      ),
      'utf8'
    );
    const layouts = readFileSync(
      resolve(
        process.cwd(),
        'components/features/library-share/LibraryShareAssetLayouts.tsx'
      ),
      'utf8'
    );

    expect(card).toContain("import { Button } from '@jovie/ui'");
    expect(
      card.match(/<Button asChild variant='secondary' size='lg'>/g)
    ).toHaveLength(2);
    expect(card).toContain('priority={priorityArtwork}');
    expect(card).not.toContain(
      'font-medium text-primary-token transition-colors hover:bg-surface-1'
    );
    expect(layouts.match(/assets\.map\(\(asset, index\)/g)).toHaveLength(3);
    expect(layouts.match(/priorityArtwork=\{index === 0\}/g)).toHaveLength(3);
  });
});

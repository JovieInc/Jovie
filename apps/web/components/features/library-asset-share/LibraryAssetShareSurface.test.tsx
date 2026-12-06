import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FOUNDER_DEMO_PERSONA } from '@/lib/demo-personas';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryAssetShareSurface } from './LibraryAssetShareSurface';
import { WEB194_PRIVATE_ASSET_VIEW } from './LibraryAssetShareSurface.stories';

describe('web-194 private asset share source contract', () => {
  it('uses only the checked-in founder release fixture', () => {
    const release = FOUNDER_DEMO_PERSONA.releases[0];
    const artist = FOUNDER_DEMO_PERSONA.profile;

    expect(WEB194_PRIVATE_ASSET_VIEW).toMatchObject({
      assetId: release.id,
      title: release.title,
      artworkUrl: release.artworkUrl,
      artistName: artist.displayName,
      artistHandle: artist.handle,
      smartLinkPath: `/${artist.handle}/${release.slug}`,
      visibility: 'private',
    });
  });

  it('renders the exact production body without a token fixture', async () => {
    const { container } = render(
      <LibraryAssetShareSurface view={WEB194_PRIVATE_ASSET_VIEW} />
    );

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: WEB194_PRIVATE_ASSET_VIEW.title,
      })
    ).toBeVisible();
    expect(
      screen.getByText(WEB194_PRIVATE_ASSET_VIEW.artistName)
    ).toBeVisible();
    expect(screen.getByText('Anyone with the link')).toBeVisible();
    expect(screen.getByRole('link', { name: /Open Release/i })).toHaveAttribute(
      'href',
      WEB194_PRIVATE_ASSET_VIEW.smartLinkPath
    );
    expect(
      screen.getByRole('img', {
        name: `${WEB194_PRIVATE_ASSET_VIEW.title} artwork`,
      })
    ).toHaveClass('object-contain');
    await expectNoA11yViolations(container);
  });

  it('describes bearer-link access without a lock or privacy claim', () => {
    const { rerender } = render(
      <LibraryAssetShareSurface view={WEB194_PRIVATE_ASSET_VIEW} />
    );
    const privateBadge = screen.getByText('Anyone with the link');
    expect(privateBadge).toHaveClass('border-subtle', 'text-secondary-token');
    expect(privateBadge.querySelector('.lucide-lock')).toBeNull();
    expect(screen.queryByText(/private/i)).toBeNull();
    expect(privateBadge.className).not.toMatch(/amber|emerald/);

    rerender(
      <LibraryAssetShareSurface
        view={{ ...WEB194_PRIVATE_ASSET_VIEW, visibility: 'public' }}
      />
    );
    const publicBadge = screen.getByText('Public Link');
    expect(publicBadge).toHaveClass('border-subtle', 'text-secondary-token');
    expect(publicBadge.className).not.toMatch(/amber|emerald/);
  });

  it('renders a release with no artwork, preview or smart link axe-clean', async () => {
    const { container } = render(
      <LibraryAssetShareSurface
        view={{
          ...WEB194_PRIVATE_ASSET_VIEW,
          artworkUrl: null,
          previewUrl: null,
          smartLinkPath: null,
        }}
      />
    );
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps a long Arabic title axe-clean in a right-to-left document', async () => {
    const title =
      'منتصف الليل على الطريق السريع، النسخة الموسعة مع كل المقاطع الإضافية';
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <LibraryAssetShareSurface
          view={{ ...WEB194_PRIVATE_ASSET_VIEW, title }}
        />
      </div>
    );
    expect(
      screen.getByRole('heading', { level: 1, name: title })
    ).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it("keeps private-token lookup and metadata in the route's server boundary", () => {
    const route = readFileSync(
      resolve(process.cwd(), 'app/p/[token]/page.tsx'),
      'utf8'
    );
    const routeData = readFileSync(
      resolve(process.cwd(), 'app/p/[token]/private-asset-share-page-data.ts'),
      'utf8'
    );
    const story = readFileSync(
      resolve(
        process.cwd(),
        'components/features/library-asset-share/LibraryAssetShareSurface.stories.tsx'
      ),
      'utf8'
    );

    expect(route).toContain('getPrivateAssetSharePageData(token)');
    expect(routeData).toContain("import 'server-only'");
    expect(routeData).toContain(
      'buildLibraryAssetSharePublicViewByToken(token)'
    );
    expect(route).toContain('notFound()');
    expect(route).toContain('<LibraryAssetShareSurface view={view} />');
    expect(story).toContain('component: LibraryAssetShareSurface');
    expect(story).toContain("registryId: 'web-194-p--[token]'");
    expect(story).toContain("route: '/p/[token]'");
    expect(story).toContain('FOUNDER_DEMO_PERSONA.releases[0]');
    expect(story).not.toContain('accessToken');
    expect(story).not.toContain('token:');
  });

  it('keeps the eyebrow Title Case, never uppercase-transformed', () => {
    const source = readFileSync(
      resolve(__dirname, './LibraryAssetShareSurface.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/\buppercase\b/);
  });
});

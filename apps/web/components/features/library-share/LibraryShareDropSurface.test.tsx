import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOUNDER_DEMO_PERSONA } from '@/lib/demo-personas';
import { LibraryShareDropSurface } from './LibraryShareDropSurface';
import { WEB171_DROP_VIEW } from './LibraryShareDropSurface.stories';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockReset();
});

describe('web-171 library share drop source contract', () => {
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

  it('keeps the gate up until the server sends the contents', () => {
    const locked = { ...WEB171_DROP_VIEW, requiresPassphrase: true };
    const { rerender } = render(
      <LibraryShareDropSurface
        view={{ ...locked, assets: [] }}
        initialUnlocked={false}
      />
    );
    expect(screen.getByTestId('library-share-passphrase-gate')).toBeVisible();

    rerender(<LibraryShareDropSurface view={locked} initialUnlocked />);
    expect(screen.queryByTestId('library-share-passphrase-gate')).toBeNull();
    expect(screen.getByTestId('library-share-drop-surface')).toBeVisible();
  });

  it('recovers from a dropped request without a reload', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <LibraryShareDropSurface
        view={{ ...WEB171_DROP_VIEW, requiresPassphrase: true, assets: [] }}
        initialUnlocked={false}
      />
    );

    await user.type(screen.getByLabelText('Passphrase'), 'open sesame');
    await user.click(screen.getByRole('button', { name: 'Unlock files' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not reach Jovie. Check your connection and try again.'
    );
    expect(screen.getByLabelText('Passphrase')).toBeEnabled();
    expect(screen.getByLabelText('Passphrase')).toHaveValue('open sesame');

    await user.click(screen.getByRole('button', { name: 'Unlock files' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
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

  it('keeps token lookup and passphrase access in the server route', () => {
    const route = readFileSync(
      resolve(process.cwd(), 'app/drop/[token]/page.tsx'),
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
    expect(story).toContain("registryId: 'web-171-drop--[token]'");
    expect(story).toContain("route: '/drop/[token]'");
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

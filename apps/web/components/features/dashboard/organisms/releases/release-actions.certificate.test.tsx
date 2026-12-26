import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContextMenuItemType } from '@/components/organisms/table';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

vi.mock('@/lib/utils/platform-detection', () => ({
  getBaseUrl: () => 'https://jov.ie',
}));

import {
  type BuildReleaseActionsOptions,
  buildReleaseActions,
} from './release-actions';

/**
 * Renders the built items the way a menu would: one button per action, with a
 * labelled group per submenu, so each handler is exercised by a real click.
 */
function ActionList({ items }: { readonly items: ContextMenuItemType[] }) {
  return (
    <ul>
      {items.map((item, index) => {
        if ('type' in item)
          return <li key={`separator-${index}`} aria-hidden />;
        if ('items' in item && item.items) {
          return (
            <li key={item.id}>
              <fieldset data-testid={`submenu-${item.id}`}>
                <legend>{item.label}</legend>
                <ActionList items={item.items} />
              </fieldset>
            </li>
          );
        }
        return (
          <li key={item.id}>
            <button
              type='button'
              disabled={'disabled' in item ? item.disabled : false}
              data-destructive={
                'destructive' in item && item.destructive ? 'true' : undefined
              }
              onClick={'onClick' in item ? item.onClick : undefined}
            >
              {item.icon}
              {item.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const share = vi.hoisted(() =>
  vi.fn(async () => ({
    assetId: 'release-1',
    openToEveryone: true,
    accessToken: 'unused',
  }))
);
vi.mock('@/lib/library/asset-share/client-mutations', () => ({
  requestLibraryAssetShareMutation: share,
}));
vi.mock('@/components/feedback', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const release: ReleaseViewModel = {
  id: 'release-1',
  profileId: 'profile-1',
  title: 'Skyline Dreams',
  slug: 'skyline-dreams',
  status: 'released',
  releaseType: 'single',
  isExplicit: false,
  releaseDate: '2026-10-21',
  totalTracks: 1,
  providers: [
    {
      key: 'spotify',
      url: 'https://open.spotify.com/album/1',
      source: 'ingested',
      updatedAt: '2026-01-01T00:00:00.000Z',
      label: 'Spotify',
      path: '/album/1',
      isPrimary: true,
    },
  ],
  spotifyPopularity: null,
  smartLinkPath: '/artist/skyline-dreams',
  isPublicLink: true,
  previewUrl: null,
  primaryIsrc: 'USABC2600001',
  upc: null,
};

function renderActions(overrides: Partial<BuildReleaseActionsOptions> = {}) {
  const onEdit = vi.fn();
  const onCopy = vi.fn().mockResolvedValue(undefined);
  const view = render(
    <ActionList
      items={buildReleaseActions({
        release,
        onEdit,
        onCopy,
        handlers: {
          onTask: vi.fn(),
          onAskJovie: vi.fn(),
          onApprovalStatusChange: vi.fn(),
          onTogglePreview: vi.fn(),
          changeLifecycle: vi.fn(),
          changeAccess: vi.fn(),
          playingId: null,
        },
        ...overrides,
      })}
    />
  );
  return { ...view, onEdit, onCopy };
}

// These render full tables and Radix menus; a loaded CI runner needs more than
// the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

describe('release actions certificate', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('copies the canonical link and opens the single provider from the submenu', async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    const { container } = renderActions();
    await user.click(screen.getByRole('button', { name: 'Copy Link' }));
    expect(await navigator.clipboard.readText()).toBe(
      'https://jov.ie/artist/skyline-dreams'
    );
    await user.click(screen.getByRole('button', { name: 'Spotify' }));
    expect(open).toHaveBeenCalledWith(
      release.providers[0].url,
      '_blank',
      'noopener,noreferrer'
    );
    expect(screen.queryByText('Release ID')).toBeNull();
    await expectNoA11yViolations(container);
  });
  it('keeps a private key out of menu items and disables tracked copies', async () => {
    const user = userEvent.setup();
    const key = 'invented-test-value';
    share.mockResolvedValueOnce({
      assetId: release.id,
      openToEveryone: false,
      accessToken: key,
    });
    const { container, onCopy } = renderActions({
      release: { ...release, isPublicLink: false },
    });
    expect(screen.queryByTestId('submenu-share:smart_link')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copy Link' }));
    expect(await navigator.clipboard.readText()).toBe(
      'https://jov.ie/artist/skyline-dreams?key=' + key
    );
    expect(container.innerHTML).not.toContain(key);
    expect(onCopy).not.toHaveBeenCalled();
  });

  it.each(['cap', 'scheduled'] as const)(
    'hides locked %s link actions',
    reason => {
      renderActions({
        isSmartLinkLocked: () => true,
        getSmartLinkLockReason: () => reason,
      });
      expect(screen.queryByText('Copy Link')).toBeNull();
      expect(screen.queryByText('Download QR Code')).toBeNull();
      expect(screen.queryByTestId('submenu-share:smart_link')).toBeNull();
    }
  );
});

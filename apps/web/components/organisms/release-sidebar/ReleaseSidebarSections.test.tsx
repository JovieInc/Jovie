import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DspStatusEntry } from '@/components/atoms/DspBadge';
import type { ProviderKey } from '@/lib/discography/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseEntityHeader } from './ReleaseSidebarSections';
import type { Release } from './types';

vi.mock('@/components/atoms/Icon', () => ({
  Icon: ({ name }: { readonly name: string }) => (
    <span data-testid={`icon-${name}`} />
  ),
}));

vi.mock('@/components/atoms/DspLogo', () => ({
  DSP_LOGO_CONFIG: {},
}));

vi.mock('@/components/molecules/drawer', () => ({
  DrawerAsyncToggle: () => null,
  DrawerFormGridRow: ({
    children,
  }: {
    readonly children?: React.ReactNode;
  }) => <div>{children}</div>,
  DrawerMediaThumb: ({
    imageClassName,
    sizeClassName,
    fallback,
  }: {
    readonly imageClassName?: string;
    readonly sizeClassName?: string;
    readonly fallback?: React.ReactNode;
  }) => (
    <div
      data-testid='release-artwork-thumb'
      data-image-class={imageClassName}
      className={sizeClassName}
    >
      {fallback}
    </div>
  ),
  DrawerSection: ({ children }: { readonly children?: React.ReactNode }) => (
    <section>{children}</section>
  ),
  DrawerSurfaceCard: ({
    children,
    testId,
  }: {
    readonly children?: React.ReactNode;
    readonly testId?: string;
  }) => <div data-testid={testId}>{children}</div>,
  EntityHeader: ({
    thumbnail,
    title,
    subtitle,
    statusGlyph,
    actions,
    'data-testid': testId,
  }: {
    readonly thumbnail?: React.ReactNode;
    readonly title?: React.ReactNode;
    readonly subtitle?: React.ReactNode;
    readonly statusGlyph?: React.ReactNode;
    readonly actions?: React.ReactNode;
    readonly 'data-testid'?: string;
  }) => (
    <div data-testid={testId ?? 'entity-header'}>
      {thumbnail}
      <h2>{title}</h2>
      <div>
        {subtitle}
        {statusGlyph}
      </div>
      {actions}
    </div>
  ),
  EntityHeaderStatusGlyph: ({ label }: { readonly label?: string }) => (
    <span
      data-testid='entity-header-status-glyph'
      role='img'
      aria-label={label}
    />
  ),
}));

vi.mock('@/components/organisms/AvatarUploadable', () => ({
  AvatarUploadable: ({
    shape,
    size,
  }: {
    readonly shape?: string;
    readonly size?: string;
  }) => (
    <div
      data-testid='release-artwork-uploadable'
      data-shape={shape}
      data-size={size}
    />
  ),
}));

vi.mock('@/components/shell/DrawerHero', () => ({
  DrawerHero: ({ children }: { readonly children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@/components/shell/DropDateChip', () => ({
  DropDateChip: () => null,
}));

vi.mock('@/components/atoms/DspBadge', () => ({
  DspStatusBadgeStack: ({ entries }: { readonly entries: DspStatusEntry[] }) =>
    entries.map(e => (
      <i key={e.id} data-testid={`dsp-${e.id}`} data-status={e.status}>
        {e.label}
      </i>
    )),
}));

vi.mock('@/components/shell/MetaPill', () => ({
  MetaPill: ({ children }: { readonly children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

vi.mock('@/components/shell/StatusBadge', () => ({
  STATUS_CHIP: {
    live: { label: 'Live', dot: '', text: '', tooltip: 'Live on DSPs' },
    scheduled: {
      label: 'Scheduled',
      dot: '',
      text: '',
      tooltip: 'Scheduled for release',
    },
    announced: {
      label: 'Announced',
      dot: '',
      text: '',
      tooltip: 'Publicly announced',
    },
    draft: { label: 'Draft', dot: '', text: '', tooltip: 'Draft' },
    hidden: { label: 'Hidden', dot: '', text: '', tooltip: 'Hidden' },
  },
}));

vi.mock('@/features/release/AlbumArtworkContextMenu', () => ({
  AlbumArtworkContextMenu: ({
    children,
  }: {
    readonly children?: React.ReactNode;
  }) => <div>{children}</div>,
  buildArtworkSizes: () => ({}),
}));

const mockRelease = {
  id: 'rel_1',
  title: 'Midnight Drive',
  artistNames: ['Example Artist'],
  releaseType: 'single',
  releaseDate: '2026-01-15',
  totalTracks: 1,
  artworkUrl: 'https://placehold.co/400x400',
  links: [],
  providers: [],
} as unknown as Release;

const providerConfig = {} as Record<
  ProviderKey,
  { label: string; accent: string }
>;

describe('ReleaseSidebarSections', () => {
  it('renders release entity header title', () => {
    render(
      <ReleaseEntityHeader
        release={mockRelease}
        footer={<span>Footer</span>}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    expect(screen.getByTestId('release-header-card')).toBeTruthy();
    expect(screen.getByText('Footer').parentElement).not.toHaveClass(
      'border-t'
    );
    expect(screen.getByText('Midnight Drive')).toBeTruthy();
  });

  it('renders multi-artist credits through the canonical conjunction formatter', () => {
    render(
      <ReleaseEntityHeader
        release={{ ...mockRelease, artistNames: ['Vigel', 'Tim White'] }}
        artistName='Tim White'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    // One canonical credit line (ds-cert:credit-format): the drawer never
    // joins artist names locally.
    expect(screen.getByText('Vigel and Tim White')).toBeTruthy();
  });

  it('keeps every artist clickable when onArtistClick is provided', async () => {
    const onArtistClick = vi.fn();
    render(
      <ReleaseEntityHeader
        release={{ ...mockRelease, artistNames: ['Vigel', 'Cosmic Gate'] }}
        artistName='Vigel'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
        onArtistClick={onArtistClick}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Cosmic Gate' }));
    expect(onArtistClick).toHaveBeenCalledWith('Cosmic Gate');
  });

  it('renders the fallback artist as the clickable credit when no artist names exist', async () => {
    const onArtistClick = vi.fn();
    render(
      <ReleaseEntityHeader
        release={{ ...mockRelease, artistNames: [] }}
        artistName='Vigel'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
        onArtistClick={onArtistClick}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Vigel' }));
    expect(onArtistClick).toHaveBeenCalledWith('Vigel');
  });

  it('exposes the release status via an icon-only glyph, never a visible word', () => {
    render(
      <ReleaseEntityHeader
        release={mockRelease}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    const glyph = screen.getByTestId('entity-header-status-glyph');
    expect(glyph).toHaveAttribute('aria-label', 'Live');
    // The status word must never render as plain visible text in the rail.
    expect(screen.queryByText('Live')).toBeNull();
  });

  it('shows the drop date, track count, and DSP stack in the header meta strip instead of the metadata list', () => {
    render(
      <ReleaseEntityHeader
        release={{ ...mockRelease, discoveryPending: true }}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    // Title block and meta strip sit on the panel's one shared inset.
    const metaStrip = screen.getByTestId('release-header-meta-strip');
    expect(screen.getByText('Finding music services…')).toBeVisible();
    expect(metaStrip.parentElement).toHaveClass('pt-3');
    expect(metaStrip.parentElement?.className).not.toMatch(/\bpx-/);
    expect(metaStrip.parentElement).toContainElement(
      screen.getByTestId('entity-header')
    );
  });

  it('uses one canonical artwork geometry and contain-fit contract', () => {
    render(
      <ReleaseEntityHeader
        release={mockRelease}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl='https://example.com/preview.mp3'
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    const artwork = screen.getByTestId('release-artwork-thumb');
    const preview = screen.getByRole('button', { name: 'Play preview' });

    expect(artwork).toHaveClass('h-10', 'w-10', 'rounded-xs');
    expect(artwork).toHaveAttribute('data-image-class', 'object-contain');
    expect(preview).toHaveClass('rounded-xs');
    expect(preview).not.toHaveClass('rounded-lg');
  });

  it('uses the banned-icon-safe AudioLines glyph for the missing-artwork fallback', () => {
    render(
      <ReleaseEntityHeader
        release={mockRelease}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    expect(screen.getByTestId('icon-AudioLines')).toBeTruthy();
    expect(screen.queryByTestId('icon-Disc3')).toBeNull();
  });

  it('passes each linked and unresolved DSP to the canonical DSP stack', () => {
    render(
      <ReleaseEntityHeader
        release={
          {
            ...mockRelease,
            providers: [
              {
                key: 'spotify',
                url: 'https://open.spotify.com/album/1',
                label: 'ignored',
                source: 'manual',
                updatedAt: '2026-01-01',
                path: '/spotify',
                isPrimary: true,
              },
              {
                key: 'tidal',
                url: 'https://tidal.com/album/1',
                label: '!!!',
                source: 'manual',
                updatedAt: '2026-01-01',
                path: '/tidal',
                isPrimary: false,
              },
            ],
          } as Release
        }
        artistName='Example Artist'
        providerConfig={
          {
            spotify: { label: '— Spotify', accent: '#1db954' },
          } as typeof providerConfig
        }
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    expect(screen.getByTestId('dsp-spotify')).toHaveTextContent('Spotify');
    expect(screen.getByTestId('dsp-tidal')).toHaveAttribute(
      'data-status',
      'live'
    );
  });

  it('keeps editable release artwork on the same xl artwork contract', () => {
    render(
      <ReleaseEntityHeader
        release={mockRelease}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork
        canRevertArtwork={false}
        onArtworkUpload={async () => 'https://example.com/uploaded.jpg'}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    expect(screen.getByTestId('release-artwork-uploadable')).toHaveAttribute(
      'data-shape',
      'artwork'
    );
    expect(screen.getByTestId('release-artwork-uploadable')).toHaveAttribute(
      'data-size',
      'xl'
    );
  });

  it('toggles the artwork preview from the overlay button on media tokens', async () => {
    const onTogglePreview = vi.fn();
    const { container } = render(
      <ReleaseEntityHeader
        release={mockRelease}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl='https://cdn.example.com/preview.mp3'
        isPlaying={false}
        onTogglePreview={onTogglePreview}
      />
    );

    const toggle = screen.getByRole('button', { name: /preview/i });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle.className).toContain('bg-ink-on-media/40');
    expect(toggle.className).not.toMatch(/(^|\s|:)bg-black/);
    await userEvent.click(toggle);
    expect(onTogglePreview).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('hides the preview toggle when there is no preview and has no a11y violations', async () => {
    const { container } = render(
      <ReleaseEntityHeader
        release={mockRelease}
        artistName='Example Artist'
        providerConfig={providerConfig}
        canUploadArtwork={false}
        canRevertArtwork={false}
        onArtworkUpload={undefined}
        onArtworkRevert={undefined}
        allowDownloads={false}
        previewUrl={null}
        isPlaying={false}
        onTogglePreview={() => undefined}
      />
    );

    expect(screen.getByRole('button', { name: /preview/i })).toBeDisabled();
    await expectNoA11yViolations(container);
  });
});

it('draws the play triangle through PlayIcon (JOV-12568)', () => {
  const src = readFileSync(resolve(__dirname, './ReleaseSidebarSections.tsx'));
  expect(String(src)).toMatch(/^(?![\s\S]*translate-x-px)[\s\S]*<PlayIcon/);
});

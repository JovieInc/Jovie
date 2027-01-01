import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import LibraryAssetPrivateShareNotFound from '@/app/p/[token]/not-found';
import { FOUNDER_DEMO_PERSONA } from '@/lib/demo-personas';
import type { LibraryAssetSharePublicView } from '@/lib/library/asset-share';
import { LibraryAssetShareSurface } from './LibraryAssetShareSurface';

const RELEASE = FOUNDER_DEMO_PERSONA.releases[0];
const ARTIST = FOUNDER_DEMO_PERSONA.profile;

export const WEB194_PRIVATE_ASSET_VIEW = {
  assetId: RELEASE.id,
  itemKind: 'release',
  title: RELEASE.title,
  artistName: ARTIST.displayName,
  artistHandle: ARTIST.handle,
  artworkUrl: RELEASE.artworkUrl,
  previewUrl: null,
  smartLinkPath: `/${ARTIST.handle}/${RELEASE.slug}`,
  visibility: 'private',
} satisfies LibraryAssetSharePublicView;

const meta = {
  title: 'Public/Routes/LibraryAssetPrivateShare',
  component: LibraryAssetShareSurface,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Deterministic source-backed presentation for web-194-p--[token]. The story mounts the exact LibraryAssetShareSurface with a checked-in founder demo release. Private-token lookup, notFound behavior, metadata, and deployed asset data remain server-route-owned.',
      },
    },
    pen: {
      registryId: 'web-194-p--[token]',
      route: '/p/[token]',
      source:
        'apps/web/components/features/library-asset-share/LibraryAssetShareSurface.tsx',
      sourceExport: 'LibraryAssetShareSurface',
      storyExport: 'Web194PrivateRelease',
      sourceSha: '00895196e53b823bb0311193b4af29f67b8849c1',
      fixture: 'FOUNDER_DEMO_PERSONA.releases[0]',
      proofTier: 'source-backed',
    },
  },
  tags: ['autodocs'],
  args: { view: WEB194_PRIVATE_ASSET_VIEW },
} satisfies Meta<typeof LibraryAssetShareSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Web194PrivateRelease: Story = {
  name: 'web-194 /p/[token] — link access',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Anyone with the link')).toBeVisible();
    await expect(canvas.queryByText('Private link')).toBeNull();
  },
};

export const RevokedMerchGrant: Story = {
  name: 'web-194 /p/[token] — revoked merch link',
  render: () => <LibraryAssetPrivateShareNotFound />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'This Share Link Is Unavailable' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'Go to Jovie' })
    ).toHaveAttribute('href', '/');
    await expect(canvas.queryByRole('img')).toBeNull();
    await expect(canvas.queryByText('Anyone with the link')).toBeNull();
  },
};

import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect, useState } from 'react';
import { DEMO_RELEASE_VIEW_MODELS } from '@/components/features/demo/mock-release-data';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { TableMetaProvider } from '@/contexts/TableMetaContext';
import {
  PRIMARY_PROVIDER_KEYS,
  PROVIDER_CONFIG,
} from '@/lib/discography/config';
import { ShellReleasesView } from './ShellReleasesView';

type ApiMock = (request: {
  url: URL;
  init?: RequestInit;
}) => Response | Promise<Response> | undefined;

const BILLING_PATH = '/api/billing/status';

/** Drives the plan gate read that the shell consults before it gates. */
function BillingFixture({
  respond,
  children,
}: Readonly<{
  respond: () => Response | Promise<Response>;
  children: ReactNode;
}>) {
  const [restore] = useState(() => {
    const apiWindow = window as Window & { __jovieApiMock?: ApiMock };
    const previous = apiWindow.__jovieApiMock;
    apiWindow.__jovieApiMock = request =>
      request.url.pathname === BILLING_PATH ? respond() : previous?.(request);
    return () => {
      apiWindow.__jovieApiMock = previous;
    };
  });
  useEffect(() => restore, [restore]);
  return <>{children}</>;
}

function withBilling(respond: () => Response | Promise<Response>): Decorator {
  return function BillingDecorator(Story) {
    return (
      <BillingFixture respond={respond}>
        <Story />
      </BillingFixture>
    );
  };
}

const withShellFrame: Decorator = function ShellFrameDecorator(Story) {
  return (
    <div className='h-152 min-h-0 bg-(--app-shell-content-surface)'>
      <TableMetaProvider>
        <HeaderActionsProvider>
          <RightPanelProvider>
            <Story />
          </RightPanelProvider>
        </HeaderActionsProvider>
      </TableMetaProvider>
    </div>
  );
};

const meta = {
  title: 'Dashboard/Releases/Shell Releases View/States',
  component: ShellReleasesView,
  parameters: { layout: 'fullscreen' },
  decorators: [withShellFrame],
  args: {
    releases: DEMO_RELEASE_VIEW_MODELS,
    providerConfig: PROVIDER_CONFIG,
    primaryProviders: PRIMARY_PROVIDER_KEYS,
    artistName: 'Bahamas',
    spotifyConnected: true,
  },
} satisfies Meta<typeof ShellReleasesView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: a Spotify import is in progress and the list shows progress. */
export const LoadingImport: Story = {
  args: {
    releases: [],
    initialImporting: true,
    initialTotalCount: DEMO_RELEASE_VIEW_MODELS.length,
  },
};

/** Empty: no releases yet, and Spotify is not connected. */
export const EmptyNotConnected: Story = {
  args: { releases: [], spotifyConnected: false },
};

/** Error: the plan gate read failed, so the shell keeps the hard gates on. */
export const ErrorPlanUnavailable: Story = {
  decorators: [
    withBilling(async () =>
      Response.json({ error: 'Billing unavailable' }, { status: 500 })
    ),
  ],
};

/** Partial: a release with no providers and no artwork. */
export const PartialReleaseNoProviders: Story = {
  args: {
    releases: [
      {
        ...DEMO_RELEASE_VIEW_MODELS[0],
        providers: [],
        artworkUrl: undefined,
        releaseDate: undefined,
      },
    ],
  },
};

/** Long content: long release and artist titles in the shell list. */
export const LongContentTitles: Story = {
  args: {
    releases: DEMO_RELEASE_VIEW_MODELS.map(release => ({
      ...release,
      title: `${release.title} (Anniversary Deluxe Edition With The Unreleased Session Tapes)`,
    })),
  },
};

/** Offline: the plan gate read never reaches the network. */
export const OfflinePlanUnavailable: Story = {
  decorators: [
    withBilling(() => Promise.reject(new TypeError('Failed to fetch'))),
  ],
};

/** Permission denied: a free plan at the soft release cap. */
export const PermissionDeniedSoftCap: Story = {
  decorators: [
    withBilling(async () => Response.json({ isPro: false, plan: 'free' })),
  ],
  args: {
    releases: DEMO_RELEASE_VIEW_MODELS,
    initialTotalCount: 250,
  },
};

/** Rtl: the shell list mirrors under a right-to-left document. */
export const RtlReleases: Story = {
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};

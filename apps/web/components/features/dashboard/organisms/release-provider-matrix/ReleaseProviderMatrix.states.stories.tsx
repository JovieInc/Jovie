import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect, useState } from 'react';
import {
  primaryProviderKeys,
  providerConfig,
} from '@/app/app/(shell)/dashboard/releases/config';
import { DemoAuthShell } from '@/components/features/demo/DemoAuthShell';
import { createDemoReleaseExperienceAdapter } from '@/components/features/demo/demo-release-experience-adapter';
import {
  DEMO_RELEASE_SIDEBAR_FIXTURES,
  DEMO_RELEASE_VIEW_MODELS,
} from '@/components/features/demo/mock-release-data';
import { ReleaseProviderMatrix } from './ReleaseProviderMatrix';

type ApiMock = (request: {
  url: URL;
  init?: RequestInit;
}) => Response | Promise<Response> | undefined;

const BILLING_PATH = '/api/billing/status';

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

const adapter = createDemoReleaseExperienceAdapter({
  releases: DEMO_RELEASE_VIEW_MODELS,
  sidebarDataByReleaseId: DEMO_RELEASE_SIDEBAR_FIXTURES,
});

const meta = {
  title: 'Dashboard/Releases/ReleaseProviderMatrix/States',
  component: ReleaseProviderMatrix,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story, context) => (
      <DemoAuthShell releasesForQuery={context.args.releases}>
        <Story />
      </DemoAuthShell>
    ),
  ],
  args: {
    releases: DEMO_RELEASE_VIEW_MODELS,
    providerConfig,
    primaryProviders: primaryProviderKeys,
    spotifyConnected: true,
    spotifyArtistName: 'Demo Artist',
    experienceAdapter: adapter,
  },
} satisfies Meta<typeof ReleaseProviderMatrix>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: a Spotify import is in progress for the whole catalog. */
export const LoadingImport: Story = {
  args: {
    releases: [],
    initialImporting: true,
    initialTotalCount: DEMO_RELEASE_VIEW_MODELS.length,
  },
};

/** Error: the plan gate read failed, so the hard gates stay on. */
export const ErrorPlanUnavailable: Story = {
  decorators: [
    withBilling(async () =>
      Response.json({ error: 'Billing unavailable' }, { status: 500 })
    ),
  ],
};

/** Partial: one release with no providers, date or artwork. */
export const PartialRelease: Story = {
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

/** Long content: long release titles in the matrix rows. */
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

/** Permission denied: a free plan sees the soft release cap gate. */
export const PermissionDeniedSoftCap: Story = {
  decorators: [
    withBilling(async () => Response.json({ isPro: false, plan: 'free' })),
  ],
  args: { initialTotalCount: 250 },
};

/** Rtl: the matrix mirrors under a right-to-left document. */
export const RtlMatrix: Story = {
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

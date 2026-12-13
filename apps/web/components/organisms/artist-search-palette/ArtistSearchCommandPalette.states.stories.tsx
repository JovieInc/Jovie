import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { fn, userEvent, within } from 'storybook/test';
import { ArtistSearchCommandPalette } from './ArtistSearchCommandPalette';

type Respond = () => Promise<Response>;

/**
 * Answers every request for one story and restores the real fetch on unmount,
 * so a palette state is produced by the component's own search lifecycle
 * rather than by a fabricated prop.
 */
function FetchFixture({
  respond,
  children,
}: Readonly<{ respond: Respond; children: ReactNode }>) {
  const [restore] = useState(() => {
    const original = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/')) return respond();
      return original(input, init);
    }) as typeof fetch;
    return () => {
      globalThis.fetch = original;
    };
  });
  useEffect(() => restore, [restore]);
  return <>{children}</>;
}

function withFetch(respond: Respond) {
  return [
    function WithFetch(Story: () => ReactNode) {
      return (
        <FetchFixture respond={respond}>
          <Story />
        </FetchFixture>
      );
    },
  ];
}

function QueryProvider({ children }: { readonly children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

async function typeArtistQuery(query: string) {
  const input = await within(document.body).findByLabelText(
    'Search Spotify artists'
  );
  await userEvent.type(input, query);
}

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the artist search palette. Each state comes from the
 * search hook's own lifecycle against a stubbed provider response.
 */
const meta = {
  title: 'Organisms/ArtistSearchPalette/ArtistSearchCommandPalette/States',
  component: ArtistSearchCommandPalette,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <QueryProvider>
        <Story />
      </QueryProvider>
    ),
  ],
  args: {
    open: true,
    onOpenChange: fn(),
    provider: 'spotify',
    onArtistSelect: fn(),
  },
} satisfies Meta<typeof ArtistSearchCommandPalette>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the provider request never resolves, so the skeleton rows stay. */
export const LoadingSearchResults: Story = {
  decorators: withFetch(() => new Promise<Response>(() => undefined)),
  play: async () => {
    await typeArtistQuery('neon');
  },
};

/** Empty: the provider answers with no artists. */
export const EmptyNoArtists: Story = {
  decorators: withFetch(async () => Response.json([])),
  play: async () => {
    await typeArtistQuery('zzzz');
  },
};

/** Error: the provider rejects the request. */
export const ErrorSearchUnavailable: Story = {
  decorators: withFetch(() =>
    Promise.reject(new TypeError('Search service unavailable'))
  ),
  play: async () => {
    await typeArtistQuery('neon');
  },
};

/** Offline: the request fails before reaching the provider. */
export const OfflineNetworkError: Story = {
  decorators: withFetch(() => Promise.reject(new TypeError('Failed to fetch'))),
  play: async () => {
    await typeArtistQuery('neon');
  },
};

/** Partial: a result with no artwork and no follow or genre metadata. */
export const PartialMissingMetadata: Story = {
  decorators: withFetch(async () =>
    Response.json([{ id: 'story-partial', name: 'Unlisted Artist', url: '' }])
  ),
  play: async () => {
    await typeArtistQuery('unlisted');
  },
};

/** Long content: an artist name and follower count past the row width. */
export const LongContentArtistName: Story = {
  decorators: withFetch(async () =>
    Response.json([
      {
        id: 'story-long',
        name: 'The Extremely Long Touring Collective of North Hollywood',
        url: '',
        followers: 1_234_567,
        genres: ['ambient', 'downtempo', 'late night'],
      },
    ])
  ),
  play: async () => {
    await typeArtistQuery('collective');
  },
};

/** Right to left: the palette in an Arabic document. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame, ...withFetch(async () => Response.json([]))],
};

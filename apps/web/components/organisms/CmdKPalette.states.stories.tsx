import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Gauge, RefreshCw } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { fn, userEvent, within } from 'storybook/test';
import { CmdKPalette } from './CmdKPalette';

type Respond = (url: string) => Promise<Response>;

type ApiMockWindow = Window & {
  __jovieApiMock?: (request: {
    url: URL;
  }) => Response | Promise<Response> | undefined;
};

/**
 * Answers the palette's provider search for one story and restores the real
 * fetch on unmount, so loading, empty, error and offline come from the
 * palette's own query lifecycle.
 */
function FetchFixture({
  respond,
  children,
}: Readonly<{ respond: Respond; children: ReactNode }>) {
  const [restore] = useState(() => {
    const original = globalThis.fetch;
    const previous = (window as ApiMockWindow).__jovieApiMock;
    (window as ApiMockWindow).__jovieApiMock = request => {
      if (request.url.pathname.includes('/api/spotify/search')) {
        return respond(request.url.toString());
      }
      return previous?.(request);
    };
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/spotify/search')) return respond(url);
      return original(input, init);
    }) as typeof fetch;
    return () => {
      globalThis.fetch = original;
      (window as ApiMockWindow).__jovieApiMock = previous;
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

async function typePaletteQuery(query: string) {
  const input = await within(document.body).findByLabelText(
    'Command Palette Search'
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

const additionalSectionsAfter = [
  {
    id: 'story-operator',
    label: 'Operator',
    items: [
      {
        kind: 'action' as const,
        action: {
          id: 'op-1',
          label: 'Rebuild the certification shard',
          description: 'Re-run the shard against the current head.',
          icon: RefreshCw,
          onSelect: () => undefined,
        },
      },
      {
        kind: 'action' as const,
        action: {
          id: 'op-2',
          label: 'Refresh the design ledger',
          description: 'Regenerate the drift ledger from the working tree.',
          icon: Gauge,
          onSelect: () => undefined,
        },
      },
    ],
  },
];

/**
 * Rendered states of the command palette. Provider search is stubbed per
 * story; quiet and busy states come from the palette's own query lifecycle.
 */
const meta = {
  title: 'Organisms/CmdKPalette/States',
  component: CmdKPalette,
  parameters: {
    layout: 'fullscreen',
    jovie: {
      uncoveredProps: [
        'additionalSectionsAfter',
        'onAdditionalSelect',
        'onHeaderChange',
      ],
    },
  },
  args: {
    profileId: 'storybook-profile',
    open: true,
    onOpenChange: fn(),
    presentation: 'dialog',
  },
} satisfies Meta<typeof CmdKPalette>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the artist search request never resolves. */
export const LoadingSearch: Story = {
  decorators: withFetch(() => new Promise<Response>(() => undefined)),
  play: async () => {
    await typePaletteQuery('neon');
  },
};

/** Empty: the query matches nothing, so the palette says so. */
export const EmptyNoMatches: Story = {
  decorators: withFetch(async () => Response.json([])),
  play: async () => {
    await typePaletteQuery('zzzzzz');
  },
};

/** Error: the provider search fails. */
export const ErrorSearchUnavailable: Story = {
  decorators: withFetch(() =>
    Promise.reject(new TypeError('Search service unavailable'))
  ),
  play: async () => {
    await typePaletteQuery('neon');
  },
};

/** Offline: the request fails before it leaves the client. */
export const OfflineNetworkError: Story = {
  decorators: withFetch(() => Promise.reject(new TypeError('Failed to fetch'))),
  play: async () => {
    await typePaletteQuery('neon');
  },
};

/** Partial: an operator palette with only its own extra sections. */
export const PartialOperatorSections: Story = {
  args: {
    operatorMode: true,
    additionalSectionsAfter,
    onAdditionalSelect: fn(),
  },
};

/** Long content: a query far wider than the search field. */
export const LongContentQuery: Story = {
  decorators: withFetch(async () => Response.json([])),
  play: async () => {
    await typePaletteQuery(
      'release planning artwork delivery metadata distribution'
    );
  },
};

/** Permission denied: customer destinations stay hidden in operator mode. */
export const PermissionDeniedOperatorOnly: Story = {
  args: {
    operatorMode: true,
    additionalSectionsAfter,
    onAdditionalSelect: fn(),
  },
};

/** Right to left: the palette in an Arabic document. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame, ...withFetch(async () => Response.json([]))],
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { userEvent, within } from 'storybook/test';
import { HeaderSearchSurface } from './HeaderSearchSurface';
import type { HeaderSearchCatalog } from './header-search-results';

const emptyCatalog: HeaderSearchCatalog = {
  conversations: [],
  profiles: [],
  releases: [],
};

const conversationsOnly: HeaderSearchCatalog = {
  conversations: [
    {
      id: 'state-thread-merch',
      title: 'Merch drop checklist',
      createdAt: '2026-11-02T00:00:00.000Z',
      updatedAt: '2026-11-03T00:00:00.000Z',
    },
  ],
  profiles: [],
  releases: [],
};

const longCatalog: HeaderSearchCatalog = {
  conversations: [],
  profiles: [],
  releases: [
    {
      id: 'state-release-long',
      title:
        'Midnight Drive Through the Neon City (Extended Club Mix featuring the Late Night Strings)',
      artistNames: [
        'The Long Weekend Collective and the Northern Lights Choir',
      ],
      smartLinkPath: '/long-weekend-collective/midnight-drive',
      provider: 'spotify',
    },
  ],
};

async function typeQuery(canvasElement: HTMLElement, query: string) {
  const canvas = within(canvasElement);
  const input = await canvas.findByRole('combobox', { name: 'Search Jovie' });
  await userEvent.type(input, query);
}

/**
 * State coverage for the header search surface. GlobalResults, LoadingResults
 * and RemoteError live in HeaderSearchSurface.stories.tsx.
 */
const meta = {
  title: 'Shell/HeaderSearchSurface States',
  component: HeaderSearchSurface,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='min-h-96 w-88 bg-(--app-shell-content-surface) p-6'>
        <Story />
      </div>
    ),
  ],
  args: {
    adapter: null,
    catalog: emptyCatalog,
    isLoading: false,
    isOpen: true,
    onOpen: () => undefined,
    onClose: () => undefined,
    className: '',
  },
} satisfies Meta<typeof HeaderSearchSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a settled query with no local results and no remote search. */
export const EmptyNoMatches: Story = {
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement, 'zzzz');
  },
};

/** Error: the remote library search fails, so the status row reports it. */
export const ErrorUnavailable: Story = {
  args: {
    remoteSearchScopeKey: 'state-scope',
    searchLibraryAssets: async () => {
      throw new Error('State story: remote search unavailable');
    },
  },
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement, 'unavailable');
    await new Promise(resolve => globalThis.setTimeout(resolve, 350));
  },
};

/** Partial: only one result group has matches. */
export const PartialResults: Story = {
  args: { catalog: conversationsOnly },
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement, 'merch');
  },
};

/** LongContent: result labels and descriptions longer than the result row. */
export const LongContentTitles: Story = {
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement, 'midnight');
  },
  args: { catalog: longCatalog },
};

/** RtlOverflow: the search surface inside a right-to-left header. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div dir='rtl' lang='ar'>
      <HeaderSearchSurface {...args} />
    </div>
  ),
};

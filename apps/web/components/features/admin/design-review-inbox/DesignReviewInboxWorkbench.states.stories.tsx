import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { expect, screen } from 'storybook/test';
import { DESIGN_REVIEW_INBOX_CATALOG } from '@/lib/ovie/design-review-inbox/catalog';
import { DesignReviewInboxWorkbench } from './DesignReviewInboxWorkbench';

/**
 * State coverage for the design review workbench; the catalog look lives in
 * DesignReviewInboxWorkbench.stories.tsx. Every read goes through the pinned
 * `window.__jovieApiMock`, so each state is driven by its real fetch path.
 */
interface ApiMockWindow extends Window {
  __jovieApiMock?: (request: {
    url: URL;
    init?: RequestInit;
  }) => Response | Promise<Response> | undefined;
}

type Respond = (request: {
  url: URL;
  init?: RequestInit;
}) => Response | Promise<Response>;

function Feed({
  respond,
  children,
}: {
  respond: Respond;
  children: ReactNode;
}) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  );
  useEffect(() => {
    const apiWindow = window as ApiMockWindow;
    const previous = apiWindow.__jovieApiMock;
    apiWindow.__jovieApiMock = request => {
      if (request.url.pathname === '/api/ovie/design-review')
        return respond(request);
      return previous?.(request);
    };
    return () => {
      apiWindow.__jovieApiMock = previous;
    };
  }, [respond]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const withFeed = (respond: Respond) => [
  function FeedDecorator(Story: () => ReactNode) {
    return (
      <Feed respond={respond}>
        <Story />
      </Feed>
    );
  },
];

const meta = {
  title: 'Features/Admin/DesignReviewInbox/DesignReviewInboxWorkbench States',
  component: DesignReviewInboxWorkbench,
} satisfies Meta<typeof DesignReviewInboxWorkbench>;

export default meta;
type Story = StoryObj<typeof meta>;

const [FIRST_ITEM] = DESIGN_REVIEW_INBOX_CATALOG;

const NEVER_RESOLVES: Respond = () => new Promise<Response>(() => undefined);
const EMPTY_FEED: Respond = () => Response.json({ items: [], selected: null });
const FAILED_FEED: Respond = () => new Response('{}', { status: 500 });
const UNLINKED_CAPTURE: Respond = () =>
  Response.json({
    items: FIRST_ITEM ? [{ ...FIRST_ITEM, pr: null }] : [],
    selected: FIRST_ITEM ? { ...FIRST_ITEM, pr: null } : null,
  });
const LONG_TITLES: Respond = () =>
  Response.json({
    items: DESIGN_REVIEW_INBOX_CATALOG.map(item => ({
      ...item,
      title: `${item.title} with the contact block, release grid, share card and every outbound link target`,
    })),
    selected: FIRST_ITEM,
  });
const RTL_TITLES: Respond = () =>
  Response.json({
    items: DESIGN_REVIEW_INBOX_CATALOG.map(item => ({
      ...item,
      title: 'ملف الفنان · عام',
    })),
    selected: FIRST_ITEM,
  });

/** Loading: the feed is still arriving. */
export const LoadingFeed: Story = {
  decorators: withFeed(NEVER_RESOLVES),
  play: async () => {
    await expect(screen.getByText('Loading design captures…')).toBeVisible();
  },
};

/** Empty: no code-rendered captures are queued. */
export const EmptyQueue: Story = {
  decorators: withFeed(EMPTY_FEED),
  play: async () => {
    await expect(
      await screen.findByText('No code-rendered captures are queued.')
    ).toBeVisible();
  },
};

/** Error: a failed read says so instead of showing an empty queue. */
export const ErrorFeedFailed: Story = {
  decorators: withFeed(FAILED_FEED),
  play: async () => {
    await expect(await screen.findByRole('alert')).toHaveTextContent(
      'Design review inbox could not load.'
    );
  },
};

/** Partial: a capture with no linked PR reads "Not linked", not blank. */
export const PartialUnlinkedCapture: Story = {
  decorators: withFeed(UNLINKED_CAPTURE),
  play: async () => {
    await expect(await screen.findByText('Not linked')).toBeVisible();
  },
};

/** Long content: long surface titles wrap inside the capture table. */
export const LongContent: Story = {
  decorators: withFeed(LONG_TITLES),
  play: async () => {
    await expect(
      (await screen.findAllByText(/contact block, release grid/)).length
    ).toBeGreaterThan(0);
  },
};

/** RTL overflow: Arabic chrome keeps the table and canvas readable. */
export const RtlOverflow: Story = {
  decorators: [
    ...withFeed(RTL_TITLES),
    function RtlDecorator(Story: () => ReactNode) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
  play: async () => {
    await expect(
      (await screen.findAllByText('ملف الفنان · عام')).length
    ).toBeGreaterThan(0);
  },
};

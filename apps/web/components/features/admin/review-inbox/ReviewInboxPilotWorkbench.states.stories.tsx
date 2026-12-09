import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { expect, screen } from 'storybook/test';
import { createPilotReviewCase } from '@/lib/ovie/review-inbox/pilot-fixture';
import { ReviewInboxPilotWorkbench } from './ReviewInboxPilotWorkbench';

/**
 * State coverage for the review pilot; the default look lives in
 * ReviewInboxPilotWorkbench.stories.tsx. Every read goes through the pinned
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

function Pilot({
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
      if (request.url.pathname === '/api/ovie/inbox') return respond(request);
      return previous?.(request);
    };
    return () => {
      apiWindow.__jovieApiMock = previous;
    };
  }, [respond]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const withPilot = (respond: Respond) => [
  function PilotDecorator(Story: () => ReactNode) {
    return (
      <Pilot respond={respond}>
        <Story />
      </Pilot>
    );
  },
];

const meta = {
  title: 'Features/Admin/ReviewInbox/ReviewInboxPilotWorkbench States',
  component: ReviewInboxPilotWorkbench,
} satisfies Meta<typeof ReviewInboxPilotWorkbench>;

export default meta;
type Story = StoryObj<typeof meta>;

const base = createPilotReviewCase();

const EMPTY_CASE: Respond = () =>
  Response.json({ case: { ...base, candidates: [] } });
const FAILED_CASE: Respond = () => new Response('{}', { status: 500 });
const OFFLINE_CASE: Respond = () =>
  Promise.reject(new TypeError('Failed to fetch'));
const NO_SESSION: Respond = () => Response.json({ case: null });
const LONG_CASE: Respond = () =>
  Response.json({
    case: {
      ...base,
      title:
        'Profile hero photo with a deliberately long subject line that must wrap inside the pilot header',
      recommendation:
        'Accept v2 after confirming every pin about the hero crop, the safe-area inset, the mobile fold and the perceived sharpness was addressed on the new revision.',
      comments: Array.from({ length: 6 }, (_, index) => ({
        id: `comment-${index}`,
        revision: 'v1',
        body: `Comment ${index + 1}: the hero crop, safe-area inset and label spacing all need another pass before this can ship.`,
        author: 'founder' as const,
      })),
    },
  });
const RTL_CASE: Respond = () =>
  Response.json({
    case: {
      ...base,
      title: 'صورة الغلاف الشخصي مع ملاحظات على الاقتصاص',
      recommendation: 'اقبل النسخة الثانية بعد معالجة الملاحظات.',
    },
  });

/** Empty: the pilot case loads with no candidate revision to review. */
export const EmptyNoCandidates: Story = {
  decorators: withPilot(EMPTY_CASE),
  play: async () => {
    await expect(await screen.findByText('Review Inbox Pilot')).toBeVisible();
    await expect(screen.queryByTestId('review-canvas')).toBeNull();
  },
};

/** Error: a failed read names the failure instead of an empty workbench. */
export const ErrorCaseFailed: Story = {
  decorators: withPilot(FAILED_CASE),
  play: async () => {
    await expect(await screen.findByRole('alert')).toHaveTextContent(
      'Pilot case could not load.'
    );
  },
};

/** Offline: the request never reaches the server and the retry is explicit. */
export const OfflineFetchFailed: Story = {
  decorators: withPilot(OFFLINE_CASE),
  play: async () => {
    await expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to fetch'
    );
  },
};

/** Permission denied: no case without an admin session, and the copy says so. */
export const PermissionDeniedNoSession: Story = {
  decorators: withPilot(NO_SESSION),
  play: async () => {
    await expect(await screen.findByRole('alert')).toHaveTextContent(
      'Refresh after admin sign-in.'
    );
  },
};

/** Long content: long subject copy and a full comment column stay inside. */
export const LongContent: Story = {
  decorators: withPilot(LONG_CASE),
  play: async () => {
    await expect(
      (await screen.findAllByText(/hero crop, safe-area inset/)).length
    ).toBeGreaterThan(0);
  },
};

/** RTL overflow: Arabic copy keeps the view switcher and canvas aligned. */
export const RtlOverflow: Story = {
  decorators: [
    ...withPilot(RTL_CASE),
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
      await screen.findByText('صورة الغلاف الشخصي مع ملاحظات على الاقتصاص')
    ).toBeVisible();
  },
};

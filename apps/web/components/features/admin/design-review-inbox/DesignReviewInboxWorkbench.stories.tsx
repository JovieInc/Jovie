import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { DESIGN_REVIEW_INBOX_CATALOG } from '@/lib/ovie/design-review-inbox/catalog';
import { DesignReviewInboxWorkbench } from './DesignReviewInboxWorkbench';

const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      queryFn: async () => ({
        items: DESIGN_REVIEW_INBOX_CATALOG,
        selected: DESIGN_REVIEW_INBOX_CATALOG[0],
      }),
    },
  },
});

const meta = {
  title: 'Features/Admin/DesignReviewInbox/DesignReviewInboxWorkbench',
  component: DesignReviewInboxWorkbench,
  decorators: [
    (Story: () => ReactNode) => (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof DesignReviewInboxWorkbench>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Catalog: Story = {};

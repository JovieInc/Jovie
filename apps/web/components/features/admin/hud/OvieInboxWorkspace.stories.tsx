import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { OvieInbox } from './OvieInbox';
import { OVIE_INBOX_FIXTURE_CASES as cases } from './OvieInboxQueueList.fixtures';
import { OvieInboxWorkspace } from './OvieInboxWorkspace';
import { OVIE_OPERATOR_INBOX_QUERY_KEY } from './useOvieInboxDecisions';

function Workspace() {
  const [client] = useState(() => {
    const result = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    result.setQueryData(OVIE_OPERATOR_INBOX_QUERY_KEY, { cases, issues: [] });
    return result;
  });
  return (
    <QueryClientProvider client={client}>
      <div className='flex h-dvh flex-col p-4'>
        <OvieInbox showHeading={false} showQueue />
      </div>
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Features/Admin/Hud/OvieInboxWorkspace',
  component: OvieInboxWorkspace,
  parameters: { layout: 'fullscreen' },
  args: {
    cases,
    now: 0,
    busy: false,
    loading: false,
    issueHref: null,
    initiallyOpen: false,
    children: null,
    onSelect: () => {},
    onSkip: () => {},
    onRefresh: () => {},
  },
} satisfies Meta<typeof OvieInboxWorkspace>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The list beside the document, as `/app/ov/inbox` renders it. */
export const Default: Story = { render: () => <Workspace /> };

import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { OvieListMembersTable } from './OvieListMembersTable';

/**
 * Column definitions are exercised through the list members table; this story
 * documents the shared grid layout for Ovie list rows.
 */
const meta: Meta<typeof OvieListMembersTable> = {
  title: 'Admin/Ovie/ListTableColumns',
  component: OvieListMembersTable,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <RightPanelProvider>
        <div className='min-h-48 bg-(--app-shell-content-surface) p-4 text-primary-token'>
          <Story />
        </div>
      </RightPanelProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof meta>;

export const ViaMembersTable: Story = {
  args: {
    rows: [],
    busy: false,
    onRunActions: fn(),
    emptyState: (
      <p className='p-4 text-sm text-secondary-token'>
        Rows render via createOvieListTableColumns inside OvieListMembersTable.
      </p>
    ),
  },
};

import '@/styles/system-b-app.css';
import {
  CommonDropdown,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Copy, Eye, Hash, Pencil, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import { TableFilterDropdown } from '@/components/molecules/filters/TableFilterDropdown';
import { GenrePicker } from '@/components/molecules/GenrePicker';
import { OverflowMenu } from '@/components/molecules/inspector/OverflowMenu';
import { DisplayMenuDropdown } from '@/components/organisms/table/molecules/DisplayMenuDropdown';
import { PageToolbarSelect } from '@/components/organisms/table/molecules/PageToolbarSelect';
import { useChatThreadContextMenu } from '@/components/shell/useChatThreadContextMenu';

/**
 * Every menu a signed-in artist meets, drawn by its real production component
 * inside the dark app shell scope. storybook-menu-family.spec.ts opens each
 * one, so menus are compared with each other instead of one at a time.
 */
function Shell({ children }: { readonly children: ReactNode }) {
  return (
    <div
      data-app-shell-frame='true'
      className='flex min-h-screen items-start bg-(--app-shell-content-surface) p-6 text-primary-token'
    >
      {children}
    </div>
  );
}

const noop = () => undefined;

const meta = {
  title: 'Verification/MenuFamily',
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
  decorators: [
    (Story, context) =>
      context.parameters.themes?.themeOverride === 'light' ? (
        <div className='min-h-screen bg-surface-1 p-6 text-primary-token'>
          <Story />
        </div>
      ) : (
        <Shell>
          <Story />
        </Shell>
      ),
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const ROW_ACTIONS = [
  { id: 'open', label: 'Open Release', icon: Eye, onClick: noop },
  { id: 'edit', label: 'Edit Details', icon: Pencil, onClick: noop },
  { id: 'copy', label: 'Copy Link', icon: Copy, onClick: noop },
  { id: 'separator', label: '' },
  {
    id: 'delete',
    label: 'Delete',
    icon: Trash2,
    onClick: noop,
    variant: 'destructive' as const,
  },
];

export const RowActions: Story = {
  render: () => (
    <TableActionMenu items={ROW_ACTIONS} trigger='custom' align='start'>
      <button type='button'>Open Menu</button>
    </TableActionMenu>
  ),
};

export const Overflow: Story = {
  render: () => (
    <OverflowMenu
      label='Open Menu'
      align='start'
      items={ROW_ACTIONS.filter(item => item.id !== 'separator').map(item => ({
        id: item.id,
        label: item.label,
        onSelect: noop,
        variant: item.variant,
        separatorBefore: item.id === 'delete',
        icon: item.icon ? <item.icon /> : undefined,
      }))}
    />
  ),
};

const PEOPLE = [
  { value: 'all', label: 'All People', menuLabel: 'All People (1,204)' },
  { value: 'known', label: 'Identified', menuLabel: 'Identified (312)' },
  { value: 'anon', label: 'Anonymous', menuLabel: 'Anonymous (892)' },
] as const;

function ToolbarChoice() {
  const [value, setValue] = useState<(typeof PEOPLE)[number]['value']>('all');
  return (
    <PageToolbarSelect
      label='Identity'
      value={value}
      options={PEOPLE}
      onValueChange={setValue}
    />
  );
}

export const ToolbarSelect: Story = { render: () => <ToolbarChoice /> };

export const FormSelect: Story = {
  render: () => (
    <Select defaultValue='all'>
      <SelectTrigger className='w-48' aria-label='Identity'>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PEOPLE.map(option => (
          <SelectItem key={option.value} value={option.value}>
            {option.menuLabel}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ),
};

export const TableFilter: Story = {
  render: () => (
    <TableFilterDropdown<string>
      headerLabel='Filter Releases'
      modal={false}
      categories={[
        {
          id: 'status',
          label: 'Status',
          iconName: 'Hash',
          selectedIds: ['active'],
          onToggle: noop,
          options: [
            { id: 'active', label: 'Active', count: 12 },
            { id: 'draft', label: 'Draft', count: 3 },
            { id: 'released', label: 'Released', count: 28 },
          ],
        },
        {
          id: 'provider',
          label: 'Provider',
          iconName: 'Globe',
          selectedIds: [],
          onToggle: noop,
          options: [{ id: 'spotify', label: 'Spotify', count: 20 }],
        },
      ]}
    />
  ),
};

function ThreadRow() {
  const { onThreadContextMenu, contextMenuOverlay } = useChatThreadContextMenu({
    activeThreadId: null,
  });
  return (
    <>
      <button
        type='button'
        onContextMenu={event =>
          onThreadContextMenu(event, {
            id: 'conv-pitch',
            title: 'Pitch tasks',
            status: 'complete',
            updatedAt: '2026-05-12T00:00:00.000Z',
          })
        }
      >
        Pitch Tasks
      </button>
      {contextMenuOverlay}
    </>
  );
}

export const ChatThread: Story = { render: () => <ThreadRow /> };

export const Genres: Story = {
  render: () => (
    <GenrePicker
      selected={['House']}
      onChange={noop}
      trigger={
        <button type='button'>
          <Hash /> Genres
        </button>
      }
    />
  ),
};

export const Display: Story = {
  render: () => (
    <DisplayMenuDropdown
      viewMode='list'
      availableViewModes={['list', 'board']}
      onViewModeChange={noop}
      groupingEnabled
      onGroupingToggle={noop}
    />
  ),
};

export const LightSelect: Story = {
  ...FormSelect,
  parameters: { themes: { themeOverride: 'light' } },
};

export const ActionShortcuts: Story = {
  render: () => (
    <CommonDropdown
      variant='dropdown'
      align='start'
      trigger={<button type='button'>Open Menu</button>}
      items={[
        {
          type: 'action',
          id: 'edit',
          label: 'Edit Details',
          icon: Pencil,
          shortcut: '⌘E',
          onClick: noop,
        },
        {
          type: 'action',
          id: 'copy',
          label: 'Copy Link',
          icon: Copy,
          shortcut: '⌘C',
          onClick: noop,
        },
        { type: 'separator', id: 'divider' },
        {
          type: 'action',
          id: 'delete',
          label: 'Delete',
          icon: Trash2,
          shortcut: '⌘⌫',
          variant: 'destructive',
          onClick: noop,
        },
      ]}
    />
  ),
};

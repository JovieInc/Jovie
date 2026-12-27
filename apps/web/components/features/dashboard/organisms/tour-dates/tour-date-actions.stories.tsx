import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import { convertContextMenuItems } from '@/components/organisms/table/molecules/TableContextMenu';
import { makeRailFixtures } from '@/tests/fixtures/right-rail-tasks-chat';
import { buildTourDateActions } from './tour-date-actions';

const meta = {
  title: 'Features/Dashboard/TourDates/Show Actions',
  component: TableActionMenu,
} satisfies Meta<typeof TableActionMenu>;
export default meta;
type Story = StoryObj<typeof meta>;
const handlers = { onEdit: fn(), onDelete: fn() };
const { show } = makeRailFixtures('full');
export const Row: Story = {
  args: {
    items: convertContextMenuItems(buildTourDateActions(show, handlers)),
  },
};
export const Editing: Story = {
  args: {
    items: convertContextMenuItems(
      buildTourDateActions(show, {
        ...handlers,
        save: { run: fn(), disabled: false, pending: false },
      })
    ),
  },
};

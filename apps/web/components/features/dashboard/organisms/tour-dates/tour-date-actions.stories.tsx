import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import { convertContextMenuItems } from '@/components/organisms/table/molecules/TableContextMenu';
import { makeRailFixtures } from '@/tests/fixtures/right-rail-tasks-chat';
import { buildTourDateActions } from './tour-date-actions';

function TourDateActions({ editing }: { readonly editing: boolean }) {
  const { show } = makeRailFixtures('full');
  const items = buildTourDateActions(show, {
    onEdit: fn(),
    onDelete: fn(),
    save: editing ? { run: fn(), disabled: false, pending: false } : undefined,
  });
  return <TableActionMenu items={convertContextMenuItems(items)} align='end' />;
}
const meta = {
  title: 'Features/Dashboard/TourDates/Show Actions',
  component: TourDateActions,
  args: { editing: false },
} satisfies Meta<typeof TourDateActions>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Row: Story = {};
export const Editing: Story = { args: { editing: true } };

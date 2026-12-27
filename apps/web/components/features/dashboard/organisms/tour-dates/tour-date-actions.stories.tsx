import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import { convertContextMenuItems } from '@/components/organisms/table/molecules/TableContextMenu';
import { buildTourDateActions } from './tour-date-actions';

function TourDateActions({ past = false }: Readonly<{ past?: boolean }>) {
  const items = buildTourDateActions(
    {
      id: 'show',
      title: 'Lumen Hall',
      confirmationStatus: 'confirmed',
      startDate: past ? '2001-11-04' : '2099-11-04',
      timezone: 'UTC',
      ticketUrl: null,
    },
    { router: { push: fn() }, onEdit: fn(), onAddTicket: fn(), onDelete: fn() }
  );
  return <TableActionMenu items={convertContextMenuItems(items)} />;
}
const meta = {
  title: 'Features/Dashboard/Actions/TourDateActions',
  component: TourDateActions,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof TourDateActions>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Past: Story = { args: { past: true } };

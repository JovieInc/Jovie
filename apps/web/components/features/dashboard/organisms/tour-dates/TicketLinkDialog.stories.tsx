import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TicketLinkDialog } from './TicketLinkDialog';

const meta = {
  title: 'Features/Dashboard/Actions/TicketLinkDialog',
  component: TicketLinkDialog,
  args: { id: 'fixture', profileId: 'demo', onClose: fn(), onSaved: fn() },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof TicketLinkDialog>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};

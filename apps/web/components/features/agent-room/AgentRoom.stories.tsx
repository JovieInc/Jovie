import '@/app/globals.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { RoomComposer } from '@/app/app/(shell)/admin/room/RoomComposer';
import { AgentRoom } from './AgentRoom';
import { AgentRoomComposer } from './AgentRoomComposer';
import { fleetRoomFixtureView } from './fixtures';

const meta = {
  title: 'Features/AgentRoom/AgentRoom',
  component: AgentRoom,
  parameters: { layout: 'padded' },
  args: { view: fleetRoomFixtureView() },
} satisfies Meta<typeof AgentRoom>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FleetRoom: Story = {};

export const EmptyRoom: Story = { args: { view: fleetRoomFixtureView([]) } };

export const ActivityUnavailable: Story = {
  args: {
    view: fleetRoomFixtureView([]),
    unavailableReason:
      'Activity could not be read just now. Refresh to retry; the roster still shows.',
  },
};

export const WithComposer: Story = {
  args: {
    composer: (
      <AgentRoomComposer
        agents={[
          { id: 'summer', name: 'Summer' },
          { id: 'chloe', name: 'Chloe' },
        ]}
        action={async () => ({ status: 'idle' })}
      />
    ),
  },
};

export const ChooseRecipient: Story = {
  args: {
    composer: (
      <RoomComposer
        agents={[
          { id: 'iris', name: 'Iris' },
          { id: 'reed', name: 'Reed' },
        ]}
        action={async () => ({ status: 'idle' })}
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const recipient = await canvas.findByRole('combobox', { name: 'To' });
    await userEvent.click(recipient);
    const page = within(canvasElement.ownerDocument.body);
    await expect(
      await page.findByRole('option', { name: 'Iris' })
    ).toBeVisible();
  },
};

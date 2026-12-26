import '@/app/globals.css';
import { projectAgentRoom } from '@jovie/agent-transport-contracts/agent-room';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { RoomComposer } from '@/app/app/(shell)/admin/room/RoomComposer';
import { AgentRoom } from './AgentRoom';
import { AgentRoomComposer } from './AgentRoomComposer';
import { FLEET_ROOM_FIXTURE_NOW, fleetRoomFixtureView } from './fixtures';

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

const recipients = [
  { id: 'iris', name: 'Iris', role: 'Design', kind: 'agent', aliases: [] },
  { id: 'reed', name: 'Reed', role: 'Support', kind: 'agent', aliases: [] },
] as const;

export const ChooseRecipient: Story = {
  args: {
    view: projectAgentRoom(
      { roomId: 'preview', title: 'Room', agents: recipients },
      [],
      FLEET_ROOM_FIXTURE_NOW
    ),
    composer: (
      <RoomComposer
        agents={recipients}
        action={async () => ({ status: 'idle' })}
      />
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const recipient = await canvas.findByRole('combobox', { name: 'To' });
    recipient.focus();
    await userEvent.keyboard('{ArrowDown}');
    const page = within(canvasElement.ownerDocument.body);
    await expect(
      await page.findByRole('option', { name: 'Iris' })
    ).toBeVisible();
  },
};

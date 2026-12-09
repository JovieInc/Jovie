import '@/app/globals.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AgentRoom } from './AgentRoom';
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
    composer: {
      agents: [
        { id: 'summer', name: 'Summer', threadRef: 'JOV-12296' },
        { id: 'chloe', name: 'Chloe', threadRef: 'JOV-7998' },
      ],
      action: async () => ({ status: 'idle' }),
    },
  },
};

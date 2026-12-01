import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import type { FleetAgentTableRow } from '@/lib/ovie/fleet-agents';
import { FleetAgentRail } from './FleetAgentRail';

const row: FleetAgentTableRow = {
  id: 'summer',
  fleetId: 'summer',
  role: 'Company governor',
  kind: 'agent',
  defaultDisplayName: 'Summer',
  readiness: 'unverified',
  presence: 'active',
  lastAt: '2026-12-01T00:00:00.000Z',
};

const meta = {
  title: 'Features/Admin/FleetAgents/FleetAgentRail',
  component: FleetAgentRail,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Contact-style rail: display name edits stay in this session; observed room activity remains separate from unverified readiness.',
      },
    },
  },
  decorators: [
    Story => (
      <RightPanelProvider>
        <div className='flex h-screen justify-end bg-(--app-shell-content-canvas)'>
          <Story />
        </div>
      </RightPanelProvider>
    ),
  ],
} satisfies Meta<typeof FleetAgentRail>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Selected: Story = {
  args: {
    row,
    displayName: 'Summer',
    onDisplayNameChange: () => {},
    onClose: () => {},
  },
};

export const Empty: Story = {
  args: {
    row: null,
    displayName: '',
    onDisplayNameChange: () => {},
    onClose: () => {},
  },
};

export const UnknownActivity: Story = {
  args: {
    ...Selected.args,
    row: { ...row, presence: null, lastAt: null },
  },
};

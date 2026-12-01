import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { PublicContact } from '@/types/contacts';
import { ProfileContactDrawerContent } from './ProfileContactDrawerContent';

const contacts: PublicContact[] = [
  {
    id: 'bookings',
    role: 'bookings',
    roleLabel: 'Bookings',
    territorySummary: 'Worldwide',
    territoryCount: 1,
    companyLabel: 'Wasserman Music',
    contactName: 'Jordan Lee',
    channels: [{ type: 'email', encoded: 'bookings@example.com' }],
  },
  {
    id: 'press',
    role: 'press_pr',
    roleLabel: 'Press',
    territorySummary: 'US & Canada',
    territoryCount: 2,
    territories: ['United States', 'Canada'],
    companyLabel: 'Shore Fire Media',
    channels: [{ type: 'email', encoded: 'press@example.com' }],
  },
];

const meta = {
  title: 'Features/Profile/ProfileContactDrawerContent',
  component: ProfileContactDrawerContent,
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    artistHandle: 'tim',
    contacts,
    primaryChannel: (contact: PublicContact) => contact.channels[0],
  },
} satisfies Meta<typeof ProfileContactDrawerContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = {};

export const ReadOnly: Story = {
  args: {
    interactive: false,
  },
};

export const Partial: Story = {
  args: {
    contacts: [
      {
        id: 'management',
        role: 'management',
        roleLabel: 'Management',
        territorySummary: '',
        territoryCount: 0,
        channels: [{ type: 'email', encoded: 'mgmt@example.com' }],
      },
    ],
  },
};

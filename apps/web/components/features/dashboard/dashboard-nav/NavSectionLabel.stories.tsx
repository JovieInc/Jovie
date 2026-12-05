import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { NavSectionLabel } from './NavSectionLabel';

const meta = {
  title: 'Dashboard/Nav/NavSectionLabel',
  component: NavSectionLabel,
  args: { sectionKey: 'follow-up', children: 'Follow-up' },
} satisfies Meta<typeof NavSectionLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FollowUp: Story = {};

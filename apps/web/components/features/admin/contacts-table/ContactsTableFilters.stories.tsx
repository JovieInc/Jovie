import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { AdminContactStageMetrics } from './AdminContactsTable';
import { ContactsTableFilters } from './ContactsTableFilters';

const metrics: AdminContactStageMetrics = {
  total: 5,
  suggested: 3,
  approved: 0,
  outreach: 0,
  profile_created: 0,
  certified: 0,
  signed_up: 1,
  claimed: 0,
  activated: 0,
  paying: 1,
  churned: 0,
};

const buildHref = (params: Record<string, string | null>) =>
  `?${new URLSearchParams(
    Object.entries(params).filter(
      (entry): entry is [string, string] => entry[1] != null
    )
  ).toString()}`;

const meta = {
  title: 'Features/Admin/ContactsTableFilters',
  component: ContactsTableFilters,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof ContactsTableFilters>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    stage: null,
    tag: null,
    tagOptions: [
      { tag: 'fundraising', count: 3 },
      { tag: 'bookface', count: 2 },
    ],
    metrics,
    buildHref,
  },
};

export const TagSelected: Story = {
  args: { ...Default.args, tag: 'fundraising' },
};

export const NoTags: Story = {
  args: { ...Default.args, tagOptions: [] },
};

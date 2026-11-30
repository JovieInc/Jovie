import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { ContactsTableSkeleton } from './ContactsTableSkeleton';

const meta = {
  title: 'Dashboard/Contacts/Table Loading Shell',
  component: ContactsTableSkeleton,
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className='h-160 bg-(--app-shell-content-surface)'>
      <ContactsTableSkeleton />
    </div>
  ),
} satisfies Meta<typeof ContactsTableSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The contacts frame while the table chunk loads on a client navigation. */
export const LoadingContacts: Story = {
  play: async ({ canvasElement }) => {
    const rows = canvasElement.querySelectorAll('tbody tr');
    await expect(rows).toHaveLength(20);
    for (const row of rows) {
      await expect(row.getBoundingClientRect().height).toBeCloseTo(44, 0);
    }
  },
};

/** At phone width the table keeps its min width and scrolls sideways. */
export const LoadingNarrow: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};

/** In a right-to-left document the toolbar and skeleton rows mirror. */
export const RtlMirrored: Story = {
  render: () => (
    <div dir='rtl' lang='ar' className='h-160 bg-(--app-shell-content-surface)'>
      <ContactsTableSkeleton />
    </div>
  ),
};

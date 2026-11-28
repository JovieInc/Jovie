import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ContactsTableLoadingShell } from './ContactsTableLoadingShell';

const meta = {
  title: 'Dashboard/Contacts/Table Loading Shell',
  component: ContactsTableLoadingShell,
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className='h-160 bg-(--app-shell-content-surface)'>
      <ContactsTableLoadingShell />
    </div>
  ),
} satisfies Meta<typeof ContactsTableLoadingShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The contacts frame while the table chunk loads on a client navigation. */
export const LoadingContacts: Story = {};

/** At phone width the table keeps its min width and scrolls sideways. */
export const LoadingNarrow: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};

/** In a right-to-left document the toolbar and skeleton rows mirror. */
export const RtlMirrored: Story = {
  render: () => (
    <div dir='rtl' lang='ar' className='h-160 bg-(--app-shell-content-surface)'>
      <ContactsTableLoadingShell />
    </div>
  ),
};

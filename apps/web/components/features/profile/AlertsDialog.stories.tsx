import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AlertsDialog } from './AlertsDialog';

const meta = {
  title: 'Features/Profile/AlertsDialog',
  component: AlertsDialog,
  parameters: { layout: 'fullscreen' },
  args: {
    title: 'Get Ivo Lindqvist alerts',
    description: 'A short email from Jovie each time new music is out.',
    onClose: () => {},
  },
} satisfies Meta<typeof AlertsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Inline: Story = { args: { inline: true } };
/** Nothing but the heading and its line, as when alerts are already on. */
export const Empty: Story = {
  args: {
    title: 'Alerts are already on',
    description: 'You can manage your Jovie Alerts anytime.',
  },
};

/** One step in: the email is on its way and only a note is left. */
export const Partial: Story = {
  args: {
    title: 'Check your email',
    description: 'Open the link we sent to nora@example.com to turn on alerts.',
    children: (
      <p className='text-sm text-secondary-token'>The link works once.</p>
    ),
  },
};

export const LongContent: Story = {
  args: {
    title: 'Get An Artist With An Unusually Long Stage Name alerts',
    description:
      'Open the link we sent to a.very.long.address.that.still.has.to.wrap@example.com to turn on alerts.',
  },
};

export const RtlOverflow: Story = {
  args: {
    title: 'تنبيهات إيفو ليندكفيست',
    description: 'رسالة قصيرة من Jovie كلما صدرت موسيقى جديدة.',
    inline: true,
  },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

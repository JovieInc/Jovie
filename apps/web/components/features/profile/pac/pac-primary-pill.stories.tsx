import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PrimaryPill } from './pac-primary-pill';

const meta = {
  title: 'Features/Profile/Pac/PrimaryPill/States',
  component: PrimaryPill,
  parameters: { layout: 'centered' },
  args: { children: 'Send a tip' },
} satisfies Meta<typeof PrimaryPill>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the action is disabled while its request is in flight. */
export const LoadingDisabled: Story = { args: { disabled: true } };

/** Empty: the glass tone before its copy lands, labelled by its action name. */
export const EmptyGlass: Story = {
  args: { children: '', tone: 'glass', ariaLabel: 'Send a tip' },
};

/** Error: a disabled card pill after a failed action. */
export const ErrorDisabledCard: Story = {
  args: { shape: 'card', disabled: true, children: 'Try again' },
};

/** Partial: the card shape without an icon or supporting copy. */
export const PartialCard: Story = {
  args: { shape: 'card', children: 'Tip' },
};

/** Long content: a long label inside the compact pill. */
export const LongContentLabel: Story = {
  args: {
    children: 'Support the next self-released single and the tour that follows',
  },
};

/** Offline: a link action stays tappable without a network round trip. */
export const OfflineLinkAction: Story = {
  args: { href: 'https://example.com/tip', children: 'Tip on Bandcamp' },
};

/** Permission denied: the action is withheld from the reader. */
export const PermissionDeniedHidden: Story = {
  args: { disabled: true, ariaLabel: 'Sign in to send a tip', children: 'Tip' },
};

/** Rtl: the card pill mirrors under a right-to-left document. */
export const RtlCard: Story = {
  args: { shape: 'card', children: 'أرسل بقشيش' },
  decorators: [
    Story => (
      <div dir='rtl' className='w-64'>
        <Story />
      </div>
    ),
  ],
};

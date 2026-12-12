import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { PrimaryPill } from './pac-primary-pill';

/**
 * The card shape only reads correctly inside the mode card that owns its CTA
 * tokens (`--profile-mode-card-cta-*`). Rendering it in a centred frame would
 * show an unresolved `var()` and prove nothing about the real surface.
 */
const ModeCardHost = (Story: () => ReactNode) => (
  <div className='profile-mode-card w-80 p-4' data-accent='ultra'>
    <Story />
  </div>
);

const meta = {
  title: 'Features/Profile/Pac/PrimaryPill/States',
  component: PrimaryPill,
  parameters: { layout: 'centered' },
  args: { children: 'Send a tip' },
} satisfies Meta<typeof PrimaryPill>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Card, solid tone: the mode-card CTA at rest and on hover. */
export const CardSolid: Story = {
  args: { shape: 'card', tone: 'solid', children: 'Get Updates' },
  decorators: [ModeCardHost],
};

/** Card, glass tone: the same CTA. The card shape ignores tone by contract. */
export const CardGlass: Story = {
  args: { shape: 'card', tone: 'glass', children: 'Get Updates' },
  decorators: [ModeCardHost],
};

/** Compact, solid tone: the conversion pill, enabled. */
export const CompactSolid: Story = {
  args: { tone: 'solid', children: 'Send a tip' },
};

/** Compact, glass tone: the listen slot sharing the tab bar's lens material. */
export const CompactGlass: Story = {
  args: { tone: 'glass', children: 'Listen' },
};

/** Loading: the action is disabled while its request is in flight. */
export const LoadingDisabled: Story = { args: { disabled: true } };

/** Empty: the glass tone before its copy lands, labelled by its action name. */
export const EmptyGlass: Story = {
  args: { children: '', tone: 'glass', ariaLabel: 'Send a tip' },
};

/** Error: a disabled card pill after a failed action. */
export const ErrorDisabledCard: Story = {
  args: { shape: 'card', disabled: true, children: 'Try again' },
  decorators: [ModeCardHost],
};

/** Partial: the card shape without an icon or supporting copy. */
export const PartialCard: Story = {
  args: { shape: 'card', children: 'Tip' },
  decorators: [ModeCardHost],
};

/** Long content: a long label inside the compact pill. */
export const LongContentLabel: Story = {
  args: {
    children: 'Support the next self-released single and the tour that follows',
  },
};

/** Routed: an in-app action stays an anchor with a real destination. */
export const RoutedLink: Story = {
  args: { href: '/tip', children: 'Send a tip' },
};

/** Offline: an absolute link that stays in the current tab. */
export const OfflineLinkAction: Story = {
  args: { href: 'https://example.com/tip', children: 'Tip on Bandcamp' },
};

/** New tab: an external action that deliberately opens away from the profile. */
export const ExternalNewTab: Story = {
  args: {
    href: 'https://example.com/tip',
    external: true,
    children: 'Tip on Bandcamp',
  },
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
      <div dir='rtl' className='profile-mode-card w-64 p-4' data-accent='ultra'>
        <Story />
      </div>
    ),
  ],
};

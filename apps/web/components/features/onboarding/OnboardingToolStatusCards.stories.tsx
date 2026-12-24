import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  OnboardingHandleConfirmedCard,
  OnboardingSocialLinkCard,
} from './OnboardingToolStatusCards';

const meta = {
  title: 'Features/Onboarding/OnboardingToolStatusCards',
  component: OnboardingSocialLinkCard,
  parameters: { layout: 'centered' },
  args: { onAttachAccount: () => {} },
  decorators: [
    Story => (
      <div style={{ width: 640, padding: 24 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof OnboardingSocialLinkCard>;

export default meta;
type Story = StoryObj<typeof meta>;

const link = (url: string | null) => ({
  state: 'output-available',
  output: { action: 'propose_social_link' as const, url },
});

export const Loading: Story = { args: { state: 'input-streaming' } };

export const Proposed: Story = {
  args: link('https://instagram.com/alexexample'),
};

export const Disabled: Story = {
  args: { ...link('https://instagram.com/alexexample'), disabled: true },
};

export const ErrorState: Story = { args: { state: 'output-error' } };

export const Rtl: Story = {
  args: link('https://instagram.com/alexexample'),
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

export const Empty: Story = { args: link(null) };

/** The pasted link has no account path yet, so a hint shows. */
export const Partial: Story = { args: link('https://instagram.com') };

export const LongContent: Story = {
  args: link(
    'https://instagram.com/an.unusually.long.artist.handle.with.many.parts'
  ),
};

export const Offline: Story = {
  args: { ...link('https://instagram.com/alexexample'), state: 'output-error' },
};

export const PermissionDenied: Story = { args: { state: 'output-denied' } };

/** The address chosen on step 3, as the transcript keeps it. */
export const HandleConfirmed: Story = {
  render: () => <OnboardingHandleConfirmedCard handle='alexexample' />,
};

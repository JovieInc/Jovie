import '../../../styles/system-b-app.css';
import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, within } from 'storybook/test';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import { UpgradeProfilePreview } from './UpgradeProfilePreview';
import { UpgradeScreen } from './UpgradeScreen';
import { STORY_PREVIEW } from './upgrade-story-fixtures';

const meta = {
  title: 'Organisms/Billing/UpgradeScreen',
  component: UpgradeScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    children: (
      <>
        <h1 className='text-2xl font-medium tracking-tight text-primary-token'>
          A centred title
        </h1>
        <p className='mt-2 text-sm text-secondary-token'>One short line.</p>
      </>
    ),
  },
} satisfies Meta<typeof UpgradeScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithBackAndPreview: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('upgrade-profile-preview')
    ).toBeVisible();
  },
  args: {
    back: (
      <button type='button' className='text-xs text-tertiary-token'>
        Not Now
      </button>
    ),
    preview: <UpgradeProfilePreview preview={STORY_PREVIEW} />,
  },
};

// Loading, failure and offline all leave the action column in place.
export const LoadingPreview: Story = {
  args: { preview: null, children: <Button type='button'>Continue</Button> },
};
export const ErrorPreview: Story = {
  args: { preview: null, children: <Button type='button'>Try Again</Button> },
};
export const OfflinePreview: Story = {
  args: {
    preview: null,
    children: <p>Check again before you pay a second time</p>,
  },
};

export const PartialNoPreview: Story = {
  args: {
    back: (
      <button type='button' className='text-xs text-tertiary-token'>
        Not Now
      </button>
    ),
  },
};

export const LongContent: Story = {
  args: {
    children: (
      <>
        <h1 className='text-2xl font-medium tracking-tight text-primary-token'>
          {`You're on ${PRO_NAME}, Ivo Lindqvist and the Midnight Harbour Lights Orchestra`}
        </h1>
        <p className='mt-2 text-sm text-secondary-token'>
          A much longer supporting line that wraps across several lines on a
          phone and still stays inside the centred column without pushing the
          frame wider than the screen.
        </p>
      </>
    ),
    preview: <UpgradeProfilePreview preview={STORY_PREVIEW} />,
  },
};

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl'>
      <Story />
    </div>
  );
}

export const Rtl: Story = {
  decorators: [RtlFrame],
  args: { ...WithBackAndPreview.args },
};

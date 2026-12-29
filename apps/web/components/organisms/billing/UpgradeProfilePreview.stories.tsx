import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { UpgradeProfilePreview } from './UpgradeProfilePreview';
import {
  STORY_PREVIEW,
  STORY_PREVIEW_LONG_NAME,
  STORY_PREVIEW_NO_PHOTO,
} from './upgrade-story-fixtures';

function Frame(Story: () => ReactNode) {
  return (
    <div className='flex h-screen max-h-svh w-80 flex-col bg-page'>
      <Story />
    </div>
  );
}

const meta = {
  title: 'Organisms/Billing/UpgradeProfilePreview',
  component: UpgradeProfilePreview,
  decorators: [Frame],
  parameters: { layout: 'centered' },
  args: { preview: STORY_PREVIEW },
} satisfies Meta<typeof UpgradeProfilePreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const NoPhoto: Story = { args: { preview: STORY_PREVIEW_NO_PHOTO } };

export const LongContentName: Story = {
  args: { preview: STORY_PREVIEW_LONG_NAME },
};

export const EmptyNoReleases: Story = {
  args: { preview: { ...STORY_PREVIEW, releases: [] } },
};

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' className='flex h-screen max-h-svh w-80 flex-col bg-page'>
      <Story />
    </div>
  );
}

export const Rtl: Story = { decorators: [RtlFrame] };

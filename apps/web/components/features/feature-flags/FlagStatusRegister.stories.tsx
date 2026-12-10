import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CODE_FLAGS } from '@/lib/flags/code-flags';
import {
  describeCodeFlagStatuses,
  STATUS_UNKNOWN,
} from '@/lib/flags/flag-status';
import { FlagStatusRegister } from './FlagStatusRegister';

const meta = {
  title: 'Feature Flags/FlagStatusRegister',
  component: FlagStatusRegister,
  parameters: {
    layout: 'padded',
  },
} satisfies Meta<typeof FlagStatusRegister>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The register as Home renders it: every flag resolved from its code default. */
export const Default: Story = {
  args: {
    rows: describeCodeFlagStatuses(name => CODE_FLAGS[name]),
  },
};

/** A deployment that could not read its flags reports unknown, not a guess. */
export const Unresolved: Story = {
  args: {
    rows: [
      {
        flag: 'YOUTUBE_THUMBNAILS_PASTE_GENERATE',
        capability: 'Paste-channel thumbnail redo',
        detail: STATUS_UNKNOWN,
        status: 'unknown',
      },
    ],
  },
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import { CopyLinkInput } from './CopyLinkInput';

/**
 * State coverage for the copyable URL field; the default look lives in
 * CopyLinkInput.stories.tsx.
 */
const meta = {
  title: 'Dashboard/Atoms/CopyLinkInput States',
  component: CopyLinkInput,
  parameters: { layout: 'centered' },
  render: args => (
    <div className='w-72'>
      <CopyLinkInput {...args} />
    </div>
  ),
} satisfies Meta<typeof CopyLinkInput>;

export default meta;
type Story = StoryObj<typeof meta>;

const LONG_URL =
  'https://jov.ie/tim?utm_source=share&utm_medium=profile&utm_campaign=release-week&utm_content=hero-card';

/** Empty: no URL yet, so the field and its copy control hold their frame. */
export const Empty: Story = {
  args: { url: '' },
  play: async () => {
    await expect(screen.getByLabelText('URL To Copy')).toHaveValue('');
  },
};

/** Partial: a short display value beside the full URL that gets copied. */
export const PartialDisplayValue: Story = {
  args: { url: 'https://jov.ie/tim', displayValue: 'jov.ie/tim' },
  play: async () => {
    await expect(screen.getByLabelText('URL To Copy')).toHaveValue(
      'jov.ie/tim'
    );
  },
};

/** Long content: a long URL truncates without pushing the copy button out. */
export const LongContent: Story = {
  args: { url: LONG_URL },
  play: async () => {
    await expect(screen.getByLabelText('URL To Copy')).toHaveValue(LONG_URL);
  },
};

/** RTL overflow: Arabic chrome keeps the copy control at the end edge. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: { url: 'https://jov.ie/تيم' },
  play: async () => {
    await expect(screen.getByLabelText('URL To Copy')).toBeVisible();
  },
};

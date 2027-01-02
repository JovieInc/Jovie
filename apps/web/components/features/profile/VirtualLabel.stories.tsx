import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { VirtualLabel } from './VirtualLabel';

const meta = {
  title: 'Profile/VirtualLabel',
  component: VirtualLabel,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof VirtualLabel>;
export default meta;
export const Inline: StoryObj<typeof meta> = {
  render: () => (
    <h1>
      Chloe <VirtualLabel />
    </h1>
  ),
};

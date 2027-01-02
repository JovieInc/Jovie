import type { Meta, StoryObj } from '@storybook/react';
import { ApprovedCompileExamples } from './scenarios';

const meta: Meta<typeof ApprovedCompileExamples> = {
  title: 'Internal/Design system compile scenarios',
  component: ApprovedCompileExamples,
};

export default meta;

type Story = StoryObj<typeof ApprovedCompileExamples>;

export const Approved: Story = {};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { RejectUnknownButtonVariantJsx } from './negative-compile';

const meta: Meta<typeof RejectUnknownButtonVariantJsx> = {
  title: 'Internal/Design system compile negatives',
  component: RejectUnknownButtonVariantJsx,
  parameters: { layout: 'centered' },
};

export default meta;

type Story = StoryObj<typeof RejectUnknownButtonVariantJsx>;

/** Fixture-only; compile-time failure is tested in `negative-compile-types.ts`. */
export const JsxVariantGuard: Story = {};

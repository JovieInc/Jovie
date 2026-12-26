import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeComposer } from './HomeComposer';
export default {
  component: HomeComposer,
  parameters: { nextjs: { appDirectory: true } },
} satisfies Meta<typeof HomeComposer>;
export const Empty: StoryObj<typeof HomeComposer> = {};

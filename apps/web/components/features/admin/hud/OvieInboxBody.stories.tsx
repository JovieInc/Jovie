import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { parseLinearAsk } from '@/lib/ovie/linear-ask';
import { prepareOperatorInboxBody } from '@/lib/ovie/linear-inbox-body';
import { PEN_DRAFT_JOV16823_BODY } from '@/lib/ovie/linear-inbox-body.fixtures';
import { OvieInboxBody } from './OvieInboxBody';

const prepared = prepareOperatorInboxBody(
  parseLinearAsk(PEN_DRAFT_JOV16823_BODY).body
);

const meta = {
  title: 'Features/Admin/Hud/OvieInboxBody',
  component: OvieInboxBody,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof OvieInboxBody>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PenDraftMarkdown: Story = {
  args: { body: prepared },
};

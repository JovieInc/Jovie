import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OvieCustomerVoiceReplyDraft } from './OvieCustomerVoiceReplyDraft';

const meta = {
  title: 'Features/Admin/Hud/OvieCustomerVoiceReplyDraft',
  component: OvieCustomerVoiceReplyDraft,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof OvieCustomerVoiceReplyDraft>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    caseId: 'summer-card:sc_demo',
    edit: {
      cardId: 'sc_demo',
      draftBody: 'Hi — thanks for writing in.\n\nChloe',
    },
    busy: false,
    onSaved: () => {},
  },
};

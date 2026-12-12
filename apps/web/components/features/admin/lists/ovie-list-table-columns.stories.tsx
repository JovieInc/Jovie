import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OvieListSuggestionsCaption } from './ovie-list-table-columns';

const meta: Meta<typeof OvieListSuggestionsCaption> = {
  title: 'Admin/Ovie/ListTableColumns',
  component: OvieListSuggestionsCaption,
  parameters: { layout: 'padded' },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const SuggestionsCaption: Story = {
  args: { children: 'Suggested for this list' },
};

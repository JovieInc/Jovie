import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { DrawerEditableTextField } from './DrawerEditableTextField';

function DrawerDecorator(Story: () => ReactNode) {
  return (
    <div className='w-60 bg-surface-0 p-3'>
      <Story />
    </div>
  );
}

function RtlDrawerDecorator(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar' className='w-60 bg-surface-0 p-3'>
      <Story />
    </div>
  );
}

function rejectSave(): Promise<void> {
  return Promise.reject(new Error('Display name could not be saved'));
}

const meta = {
  title: 'Molecules/Drawer/DrawerEditableTextField/States',
  component: DrawerEditableTextField,
  parameters: { layout: 'centered' },
  decorators: [DrawerDecorator],
  args: {
    label: 'Display name',
    value: 'Nova',
    editable: true,
    onSave: fn(() => Promise.resolve()),
  },
} satisfies Meta<typeof DrawerEditableTextField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Error: saving rejects while the field retains its draft and retry action. */
export const ErrorSaveRejected: Story = {
  args: { onSave: fn(rejectSave) },
};

/** Partial: a read-only value with a copy action and no edit handler. */
export const PartialReadOnlyCopy: Story = {
  args: {
    editable: false,
    onSave: undefined,
    copyValue: 'Nova',
    copyLabel: 'display name',
  },
};

/** Long content: a long URL value in a narrow drawer. */
export const LongContentUrl: Story = {
  args: {
    label: 'Website',
    value:
      'https://example.com/releases/the-midnight-orchestra/deluxe-edition-2030',
    monospace: true,
  },
};

/** RTL: an Arabic value in a right-to-left drawer. */
export const RtlValue: Story = {
  args: { label: 'الاسم المعروض', value: 'نوفا' },
  decorators: [RtlDrawerDecorator],
};

/** A rejected edit remains available beside its retry action. */
export const RejectedDraftRecovery: Story = {
  args: { onSave: fn(rejectSave) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: /^Edit Display name:/ })
    );
    const input = canvas.getByRole('textbox', { name: 'Edit Display name' });
    await userEvent.clear(input);
    await userEvent.type(input, 'My retained draft{Enter}');
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Display name could not be saved'
    );
    await expect(canvas.getByRole('textbox')).toHaveValue('My retained draft');
    await expect(
      canvas.getByRole('button', { name: 'Retry saving Display name' })
    ).toBeVisible();
    await userEvent.tab();
    const retry = canvas.getByRole('button', {
      name: 'Retry saving Display name',
    });
    await expect(retry).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Display name could not be saved'
    );
    await expect(retry).toHaveFocus();
  },
};

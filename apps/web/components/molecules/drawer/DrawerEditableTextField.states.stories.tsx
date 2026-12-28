import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { DrawerEditableTextField } from './DrawerEditableTextField';
import { DrawerPropertyRow } from './DrawerPropertyRow';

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

const ROWS = [
  { label: 'Location', value: '', emptyLabel: 'Add location' },
  { label: 'Hometown', value: 'Lisbon' },
  { label: 'Bio', value: '', emptyLabel: 'Add bio', multiline: true },
  {
    label: 'About',
    value: 'Makes slow songs about fast trains. Plays them at night.',
    multiline: true,
  },
] as const;

/** Opening any row, and a save that fails, moves nothing under it. */
export const RowKeepsItsSize: Story = {
  render: () => (
    <div className='space-y-2' data-testid='rows'>
      {ROWS.map(row => (
        <DrawerPropertyRow
          key={row.label}
          label={row.label}
          align={'multiline' in row ? 'start' : 'center'}
          value={
            <DrawerEditableTextField
              {...row}
              editable
              density='inline'
              onSave={rejectSave}
            />
          }
        />
      ))}
      <DrawerEditableTextField label='Link' value='jov.ie/nova' editable />
      <p>End</p>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boxes = () =>
      [...canvas.getByTestId('rows').children].map(row => {
        const { top, height } = row.getBoundingClientRect();
        return [Math.round(top * 4) / 4, Math.round(height * 4) / 4];
      });
    const before = boxes();
    for (const label of [...ROWS.map(row => row.label), 'Link']) {
      await userEvent.click(
        canvas.getByRole('button', { name: new RegExp(`^Edit ${label}:`) })
      );
      const field = canvas.getByRole('textbox', { name: `Edit ${label}` });
      await expect(field).toHaveFocus();
      await expect(boxes()).toEqual(before);
      await userEvent.type(field, label === 'Link' ? '{Escape}' : 'x{Escape}');
    }
    await userEvent.click(canvas.getByRole('button', { name: /^Edit Loc/ }));
    await userEvent.type(canvas.getByRole('textbox'), 'Porto{Enter}');
    await expect(await canvas.findByRole('alert')).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};

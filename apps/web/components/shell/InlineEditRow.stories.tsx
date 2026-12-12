import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { InlineEditRow } from './InlineEditRow';

const meta = {
  title: 'Shell/InlineEditRow',
  component: InlineEditRow,
  decorators: [
    Story => (
      <dl className='m-0 w-72'>
        <Story />
      </dl>
    ),
  ],
  args: {
    label: 'BPM',
    value: '124',
    valueTone: 'tabular',
    sourceLabel: 'Measured',
    onCommit: () => undefined,
  },
} satisfies Meta<typeof InlineEditRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Editing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Edit BPM' }));
    await expect(
      canvas.getByRole('textbox', { name: 'Edit BPM' })
    ).toHaveFocus();
  },
};

/**
 * Layout regression, measured in a real browser: the row's one control must
 * clear the 24x24 WCAG target and must not share space with a second control.
 */
export const EditableTargetSize: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const controls = canvas.getAllByRole('button');
    await expect(controls).toHaveLength(1);
    const rect = controls[0]?.getBoundingClientRect();
    await expect(rect?.width ?? 0).toBeGreaterThanOrEqual(24);
    await expect(rect?.height ?? 0).toBeGreaterThanOrEqual(24);
    const row = controls[0]?.closest('div[class*="rounded-lg"]');
    const rowRect = row?.getBoundingClientRect();
    await expect(rect?.height ?? 0).toBeGreaterThanOrEqual(
      (rowRect?.height ?? 0) - 1
    );

    await userEvent.click(controls[0] as HTMLElement);
    const input = await canvas.findByRole('textbox', { name: 'Edit BPM' });
    await expect(input).toHaveFocus();
    const inputRect = input.getBoundingClientRect();
    await expect(inputRect.width).toBeGreaterThanOrEqual(24);
    await expect(inputRect.height).toBeGreaterThanOrEqual(24);
  },
};

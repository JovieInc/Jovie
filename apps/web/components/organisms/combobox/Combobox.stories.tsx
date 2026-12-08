import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fireEvent, userEvent, within } from 'storybook/test';
import { Combobox } from './Combobox';
import type { ComboboxOption } from './types';

const options: ComboboxOption[] = [
  { id: 'one', name: 'First Artist' },
  { id: 'two', name: 'Second Artist' },
];

const meta: Meta<typeof Combobox> = {
  title: 'Organisms/Combobox/Combobox',
  component: Combobox,
  parameters: { layout: 'centered' },
};

export default meta;
type Story = StoryObj<typeof Combobox>;

function InteractiveCombobox({
  disabled = false,
  isLoading = false,
}: {
  disabled?: boolean;
  isLoading?: boolean;
}) {
  const [value, setValue] = useState<ComboboxOption | null>(null);
  return (
    <div className='w-96 bg-neutral-950 p-6'>
      <Combobox
        options={options}
        value={value}
        onChange={setValue}
        onInputChange={() => undefined}
        disabled={disabled}
        isLoading={isLoading}
      />
    </div>
  );
}

export const Default: Story = {
  render: () => <InteractiveCombobox />,
};

export const Loading: Story = {
  render: () => <InteractiveCombobox isLoading />,
};

export const Disabled: Story = {
  render: () => <InteractiveCombobox disabled />,
};

/** Real Headless UI integration: composition must not select an artist. */
export const ComposingDoesNotSelect: Story = {
  render: () => <InteractiveCombobox />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Open dropdown' })
    );
    const input = canvas.getByRole('combobox');
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, {
      key: 'Enter',
      code: 'Enter',
      isComposing: true,
      keyCode: 229,
    });
    await expect(canvas.getByText('Claim Profile')).toBeDisabled();
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    fireEvent.compositionEnd(input);
  },
};

export const EscapeClosesSuggestions: Story = {
  render: () => <InteractiveCombobox />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Open dropdown' })
    );
    const input = canvas.getByRole('combobox');
    await userEvent.keyboard('{ArrowDown}{Escape}');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toHaveFocus();
  },
};

export const LoadingDoesNotSelectPreviousResults: Story = {
  render: () => <InteractiveCombobox isLoading />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('combobox'), 'First');
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByText('Claim Profile')).toBeDisabled();
  },
};

export const SelectionAndCancellation: Story = {
  render: () => <InteractiveCombobox />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    await userEvent.type(input, 'First');
    await userEvent.keyboard('{ArrowDown}');
    const activeId = input.getAttribute('aria-activedescendant');
    await expect(activeId).toBeTruthy();
    await expect(
      input.ownerDocument.getElementById(activeId ?? '')
    ).toHaveTextContent('First Artist');
    await userEvent.keyboard('{Enter}');
    await expect(input).toHaveValue('First Artist');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await userEvent.clear(input);
    await userEvent.type(input, 'Second');
    await userEvent.keyboard('{Escape}');
    await expect(input).toHaveValue('First Artist');
    await userEvent.tab();
    await expect(input).not.toHaveFocus();
  },
};

import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MAX_MESSAGE_LENGTH } from '../types';
import { ChatInput, type ChatInputProps } from './ChatInput';

const defaults = {
  value: '',
  onChange: vi.fn(),
  onSubmit: vi.fn(),
  isLoading: false,
  isSubmitting: false,
  dictationEnabled: false,
} satisfies ChatInputProps;

function Providers({ children }: { readonly children: React.ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  );
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}

function Draft({ isLoading }: { readonly isLoading: boolean }) {
  const [value, setValue] = useState('');
  return (
    <ChatInput
      {...defaults}
      variant='hero'
      value={value}
      onChange={setValue}
      isLoading={isLoading}
    />
  );
}

describe('ChatInput certification', () => {
  it('preserves the typed draft, focus and selection through loading, then retains the draft on Escape', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Draft isLoading={false} />, {
      wrapper: Providers,
    });
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Chat Message Input',
    });

    await user.type(input, 'Keep this draft');
    input.setSelectionRange(5, 9);
    rerender(<Draft isLoading />);

    expect(input).toHaveFocus();
    expect(input).toHaveValue('Keep this draft');
    expect([input.selectionStart, input.selectionEnd]).toEqual([5, 9]);
    await user.keyboard('{Escape}');
    expect(input).not.toHaveFocus();
    expect(input).toHaveValue('Keep this draft');
  });

  it('exposes slash options while the draft field has focus', async () => {
    const user = userEvent.setup();
    const { container } = render(<Draft isLoading={false} />, {
      wrapper: Providers,
    });
    const input = screen.getByRole('textbox', { name: 'Chat Message Input' });

    await user.type(input, '/');

    expect(input).toHaveFocus();
    expect(screen.getByRole('listbox')).toHaveAttribute(
      'id',
      input.getAttribute('aria-controls')
    );
    await expectNoA11yViolations(container);
  });

  it('associates each composer with its own length warning', async () => {
    const { rerender, container } = render(
      <>
        <ChatInput {...defaults} value={'a'.repeat(MAX_MESSAGE_LENGTH + 1)} />
        <ChatInput {...defaults} value={'b'.repeat(MAX_MESSAGE_LENGTH + 2)} />
      </>,
      { wrapper: Providers }
    );
    const [first, second] = screen.getAllByRole('textbox');
    expect(first).toHaveAccessibleDescription(/1 characters? over the limit/);
    expect(second).toHaveAccessibleDescription(/2 characters over the limit/);
    expect(first).toHaveAttribute('aria-invalid', 'true');
    expect(second).toHaveAttribute('aria-invalid', 'true');
    rerender(
      <ChatInput {...defaults} value={'a'.repeat(MAX_MESSAGE_LENGTH + 1)} />
    );
    await expectNoA11yViolations(container);
  });
});

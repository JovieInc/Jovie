import { TooltipProvider } from '@jovie/ui';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { ChatInput } from './ChatInput';

const placeholder = 'Ask Jovie anything...';

function ControlledComposer({
  onSubmit = vi.fn(),
  onChange = vi.fn(),
}: Readonly<{ onSubmit?: () => void; onChange?: (value: string) => void }>) {
  const [draft, setDraft] = useState('');
  return (
    <TooltipProvider>
      <div className='w-[min(44rem,calc(100vw-2rem))]'>
        <ChatInput
          value={draft}
          onChange={next => {
            setDraft(next);
            onChange(next);
          }}
          onSubmit={onSubmit}
          isLoading={false}
          isSubmitting={false}
          placeholder={placeholder}
          variant='default'
          dictationEnabled={false}
        />
      </div>
    </TooltipProvider>
  );
}

describe('ChatInput', () => {
  it('submits the draft on Enter and keeps the composer focused', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithQueryClient(<ControlledComposer onSubmit={onSubmit} />);

    const composer = screen.getByLabelText('Chat Message Input');
    await user.type(composer, 'Announce it Friday{Enter}');

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(composer).toHaveFocus();
  });

  it('keeps the typed draft across a parent rerender and Escape', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithQueryClient(<ControlledComposer />);

    const composer = screen.getByLabelText('Chat Message Input');
    await user.type(composer, 'Draft the announcement');
    expect(composer).toHaveValue('Draft the announcement');

    rerender(<ControlledComposer />);
    await user.keyboard('{Escape}');

    expect(screen.getByLabelText('Chat Message Input')).toHaveValue(
      'Draft the announcement'
    );
  });

  it('has no axe violations for the empty composer', async () => {
    const { container } = renderWithQueryClient(<ControlledComposer />);
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with a long draft', async () => {
    const user = userEvent.setup();
    const { container } = renderWithQueryClient(<ControlledComposer />);
    await user.type(
      screen.getByLabelText('Chat Message Input'),
      'Draft the release announcement for Friday and the fan alert.'
    );
    await expectNoA11yViolations(container);
  });
});

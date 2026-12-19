import { TooltipProvider } from '@jovie/ui';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OPresenceProvider } from '@/components/organisms/o-presence/OPresenceProvider';
import { PageComposerHost } from '@/components/organisms/o-presence/PageComposerHost';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { mockTextareaMirrorLines } from '@/tests/utils/textarea-mirror-lines';
import { ChatInput } from './ChatInput';

const placeholder = 'Ask Jovie anything...';

function ControlledComposer({
  onSubmit = vi.fn(),
  onChange = vi.fn(),
  variant = 'default',
  clearOnSubmit = false,
}: Readonly<{
  onSubmit?: () => void;
  onChange?: (value: string) => void;
  variant?: 'default' | 'hero';
  clearOnSubmit?: boolean;
}>) {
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
          onSubmit={() => {
            onSubmit();
            if (clearOnSubmit) setDraft('');
          }}
          isLoading={false}
          isSubmitting={false}
          placeholder={placeholder}
          variant={variant}
          dictationEnabled={false}
        />
      </div>
    </TooltipProvider>
  );
}

describe('ChatInput', () => {
  it('keeps the hosted mark in the toolbar even without attachments', () => {
    const view = renderWithQueryClient(
      <OPresenceProvider>
        <PageComposerHost>
          <ControlledComposer />
        </PageComposerHost>
      </OPresenceProvider>
    );
    const field = screen.getByTestId('chat-input-inline-field');
    const anchor = view.container.querySelector<HTMLSpanElement>(
      '[data-o-anchor="composer"]'
    );
    expect(anchor).not.toBeNull();
    expect(field.nextElementSibling).toContainElement(anchor);
  });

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

  it('keeps the hero pill while typing one line, opens the card on a second line, and returns after send', async () => {
    const restore = mockTextareaMirrorLines();
    try {
      const user = userEvent.setup();
      renderWithQueryClient(
        <ControlledComposer variant='hero' clearOnSubmit />
      );
      const composer = screen.getByLabelText('Chat Message Input');
      // The field fills the pill row; the card stacks it above the toolbar.
      const field = () => screen.getByTestId('chat-input-inline-field');
      const isPill = () => field().className.includes('flex-1');

      await user.type(composer, 'H');
      expect(isPill()).toBe(true);
      await user.type(composer, 'ey there');
      expect(isPill()).toBe(true);

      await user.type(composer, '{Shift>}{Enter}{/Shift}second line');
      expect(isPill()).toBe(false);

      await user.keyboard('{Enter}');
      expect(composer).toHaveValue('');
      expect(composer).toHaveFocus();
      expect(isPill()).toBe(true);
    } finally {
      restore();
    }
  });

  it('offers file attachments as upload, not drop, in the slash menu', async () => {
    const user = userEvent.setup();
    function AttachComposer() {
      const [draft, setDraft] = useState('');
      return (
        <TooltipProvider>
          <ChatInput
            value={draft}
            onChange={setDraft}
            onSubmit={vi.fn()}
            onFileAttach={vi.fn()}
            isLoading={false}
            isSubmitting={false}
            placeholder={placeholder}
            dictationEnabled={false}
          />
        </TooltipProvider>
      );
    }
    renderWithQueryClient(<AttachComposer />);
    await user.type(screen.getByPlaceholderText(placeholder), '/');
    expect(await screen.findByText('Upload or browse')).toBeInTheDocument();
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

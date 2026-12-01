import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { WaitlistIntakeChat } from './WaitlistIntakeChat';

afterEach(() => vi.unstubAllGlobals());

function observeOverflow() {
  const callbacks = new Set<() => void>();
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class implements ResizeObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      notify: () => void;
      constructor(callback: ResizeObserverCallback) {
        this.notify = () => callback([], this);
        callbacks.add(this.notify);
      }
      disconnect() {
        callbacks.delete(this.notify);
        disconnect();
      }
    }
  );
  return {
    resize: () =>
      act(() => {
        for (const callback of callbacks) callback();
      }),
    disconnect,
  };
}

function setScrollExtent(node: HTMLElement, content: number, viewport: number) {
  Object.defineProperties(node, {
    scrollHeight: { configurable: true, value: content },
    clientHeight: { configurable: true, value: viewport },
  });
}

describe('WaitlistIntakeChat', () => {
  it('shows the signed-in email in the header on the tertiary text token', async () => {
    const { container } = render(
      <WaitlistIntakeChat userEmail='artist@example.com' />
    );
    const email = screen.getByText('artist@example.com');
    expect(email).toHaveClass('text-tertiary-token');
    expect(container.innerHTML).not.toMatch(/text-white|border-white|bg-white/);
    await expectNoA11yViolations(container);
  });

  it('names the answer field after the current prompt and the send button by action', () => {
    render(<WaitlistIntakeChat userEmail={null} />);
    expect(screen.queryByText('artist@example.com')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Send answer' })
    ).toBeInTheDocument();
    const terms = document.querySelectorAll('dt');
    expect(terms.length).toBeGreaterThan(0);
    for (const term of terms) {
      expect(term).toHaveClass('text-tertiary-token');
    }
  });

  it('lets keyboard users enter the conversation and return to their unsent answer', async () => {
    const user = userEvent.setup();
    const observer = observeOverflow();
    render(<WaitlistIntakeChat userEmail={null} />);
    const conversation = screen.getByRole('log', {
      name: 'Access Request Conversation',
    });
    setScrollExtent(conversation, 600, 200);
    observer.resize();
    await user.tab();
    expect(conversation).toHaveFocus();
    expect(conversation).toHaveAttribute('aria-live', 'polite');
    await user.tab();
    const answer = screen.getByRole('textbox');
    expect(answer).toHaveFocus();
    await user.type(answer, 'artist');
    await user.tab({ shift: true });
    expect(conversation).toHaveFocus();
    await user.tab();
    expect(answer).toHaveFocus();
    expect(answer).toHaveValue('artist');
    expect(
      screen.getByRole('form', { name: 'Access Request Answer' })
    ).toContainElement(answer);
  });

  it('adds only overflowing regions to the Tab order and remeasures content and resize', async () => {
    const user = userEvent.setup();
    const observer = observeOverflow();
    const { container, unmount } = render(
      <WaitlistIntakeChat userEmail={null} />
    );
    const conversation = screen.getByRole('log');
    const context = screen.getByRole('complementary', {
      name: 'Saved Context',
    });
    expect(conversation).not.toHaveAttribute('tabindex');
    expect(context).not.toHaveAttribute('tabindex');
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveFocus();

    setScrollExtent(conversation, 600, 200);
    setScrollExtent(context, 400, 200);
    // Submitting an answer remeasures new transcript and context content.
    await user.type(screen.getByRole('textbox'), 'artist');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(conversation).toHaveAttribute('tabindex', '0');
    expect(context).toHaveAttribute('tabindex', '0');
    expect(conversation).toHaveAttribute('aria-live', 'polite');
    await expectNoA11yViolations(container);

    setScrollExtent(conversation, 600, 800);
    setScrollExtent(context, 400, 800);
    observer.resize();
    expect(conversation).not.toHaveAttribute('tabindex');
    expect(context).not.toHaveAttribute('tabindex');
    const cleaned = observer.disconnect.mock.calls.length;
    unmount();
    expect(observer.disconnect).toHaveBeenCalledTimes(cleaned + 1);
  });

  it('draws the answer field as a host-drawn input in the shared shell', async () => {
    const user = userEvent.setup();
    const { container } = render(<WaitlistIntakeChat userEmail={null} />);

    const input = screen.getByRole('textbox', {
      name: 'What handle should people use to find you?',
    });
    expect(input).toHaveAttribute('data-host-drawn');
    expect(input.closest('[data-component="composite-field"]')).toHaveAttribute(
      'data-surface',
      'field'
    );
    await user.type(input, '@artist');
    expect(input).toHaveValue('@artist');
    await expectNoA11yViolations(container);
  });

  it('rejects a short acknowledgement and keeps the field after the error', async () => {
    const user = userEvent.setup();
    const { container } = render(<WaitlistIntakeChat userEmail={null} />);

    await user.type(screen.getByRole('textbox'), 'k');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass('text-error');
    expect(screen.getByRole('textbox')).toHaveValue('k');
    await expectNoA11yViolations(container);
  });

  it('offers Skip on optional steps through the design system button', async () => {
    const user = userEvent.setup();
    render(<WaitlistIntakeChat userEmail={null} />);

    await user.type(screen.getByRole('textbox'), 'artist');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));
    await user.type(
      screen.getByRole('textbox'),
      'https://instagram.com/artist'
    );
    await user.click(screen.getByRole('button', { name: 'Send answer' }));

    const skip = screen.getByRole('button', { name: 'Skip' });
    expect(skip).toHaveAttribute('data-variant', 'secondary');
    await user.click(skip);
    expect(
      screen.getByRole('textbox', {
        name: 'What artist name should Jovie use for your release context?',
      })
    ).toBeInTheDocument();
  });

  it('replaces the final answer after a failed-save retry without duplicating it', async () => {
    const user = userEvent.setup();
    let finishRetry!: (response: Response) => void;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ outcome: 'save_failed' }, { status: 503 })
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>(resolve => {
            finishRetry = resolve;
          })
      );
    vi.stubGlobal('fetch', fetch);
    render(<WaitlistIntakeChat userEmail='artist@example.com' />);
    const answer = async (value: string) => {
      await user.type(screen.getByRole('textbox'), value);
      await user.click(
        screen.getByRole('button', { name: /send answer|save request/i })
      );
    };
    await answer('artist');
    await answer('https://instagram.com/artist');
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    await answer('A new single rollout');
    await answer('Keeping assets organized');
    await answer('Reach more listeners');
    await screen.findByRole('heading', {
      name: 'Your request could not be saved',
    });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await answer('Reach listeners with a clear launch plan');

    expect(screen.queryByText('Reach more listeners')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save request' })).toBeDisabled();
    const retryPayload = JSON.parse(fetch.mock.calls[1][1].body);
    expect(
      retryPayload.transcript.filter(
        (entry: { questionId: string }) => entry.questionId === 'launchGoal'
      )
    ).toEqual([
      expect.objectContaining({
        answer: 'Reach listeners with a clear launch plan',
        skipped: false,
      }),
    ]);
    await act(async () =>
      finishRetry(Response.json({ outcome: 'already_waitlisted' }))
    );
  });
});

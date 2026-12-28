import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SidebarLinkInput } from './SidebarLinkInput';

describe('SidebarLinkInput', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(async () => {
    // The field schedules blur timers (autosuggest close, empty cancel); flush
    // them before teardown so none fires after the DOM is gone.
    cleanup();
    await vi.advanceTimersByTimeAsync(300);
    vi.useRealTimers();
  });

  it('keeps eight lines from ten, handles a slow first save and lets the artist name each link', async () => {
    const first = Promise.withResolvers<void>();
    const save = vi
      .fn()
      .mockResolvedValue(undefined)
      .mockReturnValueOnce(first.promise);
    const text = [
      'https://billets.example/été',
      'no address',
      ...Array.from(
        { length: 7 },
        (_, i) => `https://store.example/product/${i}`
      ),
      'http://no.example',
    ].join('\n');
    render(
      <SidebarLinkInput
        categoryFilter='social'
        onAdd={vi.fn()}
        existingPlatforms={['website']}
        onCancel={vi.fn()}
        onSaveLink={save}
      />
    );
    fireEvent.paste(screen.getByLabelText('Add Link'), {
      clipboardData: { getData: () => text },
    });
    expect(screen.getAllByText(/starts with https/)).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Link name 1'), {
      target: { value: 'Billets' },
    });
    fireEvent.change(screen.getByLabelText('Link name 3'), {
      target: { value: 'not sure' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add to page' }));
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    expect(screen.queryByText('Added')).toBeNull();
    first.resolve();
    await waitFor(() => expect(screen.getAllByText('Added')).toHaveLength(8));
    expect(save).toHaveBeenCalledTimes(8);
    expect(save.mock.calls[0][0].suggestedTitle).toBe('Billets');
    expect(save.mock.calls[1][0].suggestedTitle).toBe('store.example');
  });

  it('renders the link URL input', () => {
    render(
      <SidebarLinkInput
        categoryFilter='social'
        existingPlatforms={[]}
        onAdd={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('calls onCancel when Escape is pressed with the autosuggest closed', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();

    render(
      <SidebarLinkInput
        categoryFilter='social'
        existingPlatforms={[]}
        onAdd={vi.fn()}
        onCancel={onCancel}
      />
    );

    const input = screen.getByRole('textbox');
    input.focus();
    await user.keyboard('{Escape}');

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('focuses the field on open and keeps typed text and focus across a rerender', async () => {
    const user = userEvent.setup();
    const props = {
      categoryFilter: 'social' as const,
      existingPlatforms: [],
      onAdd: vi.fn(),
      onCancel: vi.fn(),
    };
    const { container, rerender } = render(<SidebarLinkInput {...props} />);
    const input = screen.getByRole('textbox', { name: 'Add Link' });
    expect(input).toHaveFocus();

    await user.type(
      input,
      'https://instagram.com/an-extremely-long-handle-that-keeps-on-going'
    );
    rerender(<SidebarLinkInput {...props} />);

    expect(input).toHaveValue(
      'https://instagram.com/an-extremely-long-handle-that-keeps-on-going'
    );
    expect(input).toHaveFocus();
    await expectNoA11yViolations(container);
  });

  it('adds the detected link from the Add row', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(
      <SidebarLinkInput
        categoryFilter='social'
        existingPlatforms={[]}
        onAdd={onAdd}
        onCancel={vi.fn()}
      />
    );

    await user.type(
      screen.getByRole('textbox', { name: 'Add Link' }),
      'https://instagram.com/demo'
    );
    await user.click(
      screen.getByRole('button', { name: /instagram\.com\/demo/ })
    );

    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('renders in a right-to-left container without a11y violations', async () => {
    const { container } = render(
      <div dir='rtl'>
        <SidebarLinkInput
          categoryFilter='social'
          existingPlatforms={[]}
          onAdd={vi.fn()}
          onCancel={vi.fn()}
        />
      </div>
    );
    await expectNoA11yViolations(container);
  });
});

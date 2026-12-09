import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DrawerEditableTextField } from './DrawerEditableTextField';

describe('DrawerEditableTextField recovery', () => {
  it('retains a rejected draft with local error and retries the same value once', async () => {
    const onSave = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValue(undefined);
    render(
      <DrawerEditableTextField
        label='Name'
        value='Original'
        editable
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'My draft' },
    });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Connection lost')
    );
    expect(screen.getByRole('textbox')).toHaveValue('My draft');
    fireEvent.click(screen.getByRole('button', { name: 'Retry saving Name' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave).toHaveBeenLastCalledWith('My draft');
  });

  it('keeps incoming updates from replacing the active draft or committing on blur', () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <DrawerEditableTextField
        label='Name'
        value='Original'
        editable
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'My draft' },
    });
    rerender(
      <DrawerEditableTextField
        label='Name'
        value='Updated elsewhere'
        editable
        onSave={onSave}
      />
    );
    expect(screen.getByRole('textbox')).toHaveValue('My draft');
    fireEvent.blur(screen.getByRole('textbox'));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Discard draft for Name' })
    );
    expect(
      screen.getByRole('button', { name: /^Edit Name:/ })
    ).toHaveTextContent('Updated elsewhere');
  });
  it('overwrites an incoming update only after an explicit Save draft action', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <DrawerEditableTextField
        label='Name'
        value='Original'
        editable
        onSave={onSave}
      />
    );
    await user.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), 'My draft');
    rerender(
      <DrawerEditableTextField
        label='Name'
        value='Updated elsewhere'
        editable
        onSave={onSave}
      />
    );
    const input = screen.getByRole('textbox');
    expect(input).toHaveAccessibleDescription(/This value changed elsewhere/);
    await user.keyboard('{Enter}');
    expect(onSave).not.toHaveBeenCalled();
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'Save draft for Name' })
    ).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    );
    expect(onSave).toHaveBeenCalledExactlyOnceWith('My draft');
    expect(screen.getByRole('button', { name: /^Edit Name:/ })).toHaveFocus();
  });

  it('uses the latest normalized value when reopening after a pending save', async () => {
    let finish!: () => void;
    const onSave = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    const { rerender } = render(
      <DrawerEditableTextField
        label='Name'
        value='Original'
        editable
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'draft' },
    });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onSave).toHaveBeenCalledTimes(1);
    rerender(
      <DrawerEditableTextField
        label='Name'
        value='Normalized Draft'
        editable
        onSave={onSave}
      />
    );
    finish();
    await waitFor(() =>
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    expect(screen.getByRole('textbox')).toHaveValue('Normalized Draft');
  });

  it('does not steal onward focus or silently retry after a rejected keyboard save', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockRejectedValue(new Error('Try again'));
    render(
      <>
        <DrawerEditableTextField
          label='Name'
          value='Original'
          editable
          onSave={onSave}
        />
        <button type='button'>Next field</button>
      </>
    );
    await user.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), 'My draft{Enter}');
    await screen.findByRole('alert');
    await user.type(screen.getByRole('textbox'), ' corrected');
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    expect(screen.getByRole('button', { name: 'Next field' })).toHaveFocus();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('textbox')).toHaveValue('My draft corrected');
  });
  it('preserves onward focus while an earlier keyboard save resolves', async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const onSave = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    render(
      <>
        <DrawerEditableTextField
          label='Name'
          value='Original'
          editable
          onSave={onSave}
        />
        <button type='button'>Next field</button>
      </>
    );
    await user.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), 'My draft{Enter}');
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    finish();
    await waitFor(() =>
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    );
    expect(screen.getByRole('button', { name: 'Next field' })).toHaveFocus();
  });

  it('keeps the keyboard retry control focused when retry rejects again', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockRejectedValue(new Error('Connection lost'));
    render(
      <DrawerEditableTextField
        label='Name'
        value='Original'
        editable
        onSave={onSave}
      />
    );
    await user.click(screen.getByRole('button', { name: /^Edit Name:/ }));
    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), 'My draft{Enter}');
    await screen.findByRole('alert');
    await user.tab();
    const retry = screen.getByRole('button', { name: 'Retry saving Name' });
    expect(retry).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    await screen.findByRole('alert');
    expect(retry).toHaveFocus();
  });
});

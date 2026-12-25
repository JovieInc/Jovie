import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DeferredSelect } from './deferred-select';

const loaded = vi.hoisted(() => vi.fn());
vi.mock('./select', async importOriginal => {
  loaded();
  return importOriginal<typeof import('./select')>();
});

const options = [
  { value: 'hidden', label: 'Private' },
  { value: 'visible', label: 'Public' },
];
const trigger = () => screen.getByRole('combobox', { name: 'Link Access' });

function setup(disabled = false) {
  const onValueChange = vi.fn();
  render(
    <DeferredSelect
      label='Link Access'
      value='hidden'
      options={options}
      disabled={disabled}
      onValueChange={onValueChange}
    />
  );
  return { user: userEvent.setup(), onValueChange };
}

describe('DeferredSelect', () => {
  it('loads Select only on opening, never on focus', async () => {
    const { user } = setup();
    await user.tab();
    expect(trigger()).toHaveFocus();
    expect(loaded).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeVisible();
    expect(loaded).toHaveBeenCalledOnce();
  });
  it.each(['{Enter}', ' ', '{ArrowDown}', '{ArrowUp}'])(
    'opens with %s and selects using the keyboard',
    async key => {
      const { user, onValueChange } = setup();
      expect(trigger()).toHaveTextContent('Private');
      trigger().focus();
      await user.keyboard(key);
      const active = await screen.findByRole('option', { name: 'Private' });
      await waitFor(() => expect(active).toHaveFocus());
      await user.keyboard('{ArrowDown}');
      await waitFor(() =>
        expect(screen.getByRole('option', { name: 'Public' })).toHaveFocus()
      );
      await user.keyboard('{Enter}');
      expect(onValueChange).toHaveBeenCalledExactlyOnceWith('visible');
      await waitFor(() => expect(trigger()).toHaveFocus());
    }
  );
  it('cycles the closed Link Access options on P without opening', async () => {
    const { user, onValueChange } = setup();
    trigger().focus();
    await user.keyboard('p');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('visible');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger()).toHaveFocus();
  });
  it('opens and reopens from a click', async () => {
    const { user } = setup();
    await user.click(trigger());
    expect(await screen.findByRole('listbox')).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger()).toHaveFocus());
    await user.click(trigger());
    expect(await screen.findByRole('listbox')).toBeVisible();
  });
  it('leaves a disabled field closed', async () => {
    const { user } = setup(true);
    expect(trigger()).toBeDisabled();
    await user.click(trigger());
    expect(screen.queryByRole('listbox')).toBeNull();
  });
  it.each(['escape', 'blur'])('cancels a pending open on %s', async action => {
    setup();
    const initial = trigger();
    fireEvent.click(initial);
    if (action === 'escape') fireEvent.keyDown(initial, { key: 'Escape' });
    else initial.blur();
    await import('./select');
    expect(trigger()).toBe(initial);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

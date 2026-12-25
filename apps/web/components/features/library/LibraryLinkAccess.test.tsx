import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryLinkAccess } from './LibraryLinkAccess';

function setup(disabled = false) {
  const onValueChange = vi.fn();
  const { container } = render(
    <LibraryLinkAccess
      value='hidden'
      disabled={disabled}
      onValueChange={onValueChange}
    />
  );
  const group = within(screen.getByRole('radiogroup', { name: 'Link Access' }));
  return {
    user: userEvent.setup(),
    container,
    onValueChange,
    privateOption: group.getByRole('radio', { name: 'Private' }),
    publicOption: group.getByRole('radio', { name: 'Public' }),
  };
}

describe('LibraryLinkAccess', () => {
  it('exposes both choices without loading a menu', async () => {
    const { user, privateOption, publicOption, container } = setup();
    expect(privateOption).toBeChecked();
    expect(publicOption).not.toBeChecked();
    await user.tab();
    expect(privateOption).toHaveFocus();
    expect(screen.queryByRole('combobox')).toBeNull();
    await expectNoA11yViolations(container);
  });
  it.each(['{ArrowRight>}', '{ArrowDown>}', '{ArrowLeft>}', '{ArrowUp>}'])(
    'selects Public with %s',
    async key => {
      const { user, onValueChange, privateOption, publicOption } = setup();
      privateOption.focus();
      await user.keyboard(key);
      await waitFor(() => expect(publicOption).toHaveFocus());
      expect(onValueChange).toHaveBeenCalledWith('visible');
    }
  );
  it('keeps access unchanged on Escape', async () => {
    const { user, onValueChange, privateOption } = setup();
    privateOption.focus();
    await user.keyboard('{Escape}');
    expect(privateOption).toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();
  });
  it('changes access from a click', async () => {
    const { user, publicOption, onValueChange } = setup();
    await user.click(publicOption);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('visible');
  });
  it('prevents both changes while saving', async () => {
    const { privateOption, publicOption, onValueChange, user } = setup(true);
    expect(privateOption).toBeDisabled();
    expect(publicOption).toBeDisabled();
    await user.tab();
    expect(privateOption).not.toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

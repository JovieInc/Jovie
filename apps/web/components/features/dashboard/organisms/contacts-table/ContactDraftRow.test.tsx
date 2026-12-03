import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { ContactDraftRow } from './ContactDraftRow';

it('keeps focus inside the row on Shift+Tab and commits when focus leaves', async () => {
  const onCommit = vi.fn(async () => undefined);
  function DraftFixture() {
    const nameInput = useRef<HTMLInputElement>(null);
    const addButton = useRef<HTMLButtonElement>(null);

    return (
      <>
        <table>
          <caption>Contacts</caption>
          <ContactDraftRow
            columnCount={1}
            draft={{
              key: 'draft',
              input: {
                profileId: 'profile',
                role: 'bookings',
                territories: [],
                personName: '',
                companyName: '',
                email: '',
                phone: '',
              },
            }}
            nameInput={nameInput}
            addButton={addButton}
            focusName={() => nameInput.current?.focus()}
            onUpdate={() => undefined}
            onCancel={() => undefined}
            onCommit={onCommit}
          />
        </table>
        <button type='button'>Outside editor</button>
      </>
    );
  }

  render(<DraftFixture />);
  const user = userEvent.setup();
  const name = screen.getByRole('textbox', { name: 'Name' });
  const email = screen.getByRole('textbox', { name: 'Email' });
  expect(name).toHaveFocus();

  email.focus();
  await user.tab({ shift: true });
  expect(screen.getByRole('textbox', { name: 'Company' })).toHaveFocus();
  fireEvent.blur(document.activeElement!, { relatedTarget: null });
  expect(onCommit).not.toHaveBeenCalled();

  screen.getByRole('button', { name: 'Outside editor' }).focus();
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('exit');
});

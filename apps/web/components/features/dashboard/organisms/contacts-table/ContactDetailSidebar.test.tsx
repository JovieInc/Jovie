import { TooltipProvider } from '@jovie/ui';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ContactDetailSidebar } from './ContactDetailSidebar';

vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({ success: vi.fn(), error: vi.fn() }),
}));

import { peopleRailFixture } from '@/tests/fixtures/people-rail-fixtures';

const { contact } = peopleRailFixture('full');
function Harness({
  initial,
  onUpdate,
  onSave,
  onClose,
  onDelete,
}: Readonly<{
  initial: EditableContact | null;
  onUpdate: (updates: Partial<EditableContact>) => void;
  onSave: () => void;
  onClose: () => void;
  onDelete: () => void;
}>) {
  const [current, setCurrent] = useState(initial);
  return (
    <ContactDetailSidebar
      contact={current}
      isOpen
      onClose={onClose}
      onSave={onSave}
      onDelete={onDelete}
      onUpdate={updates => {
        onUpdate(updates);
        setCurrent(prev => (prev ? { ...prev, ...updates } : prev));
      }}
    />
  );
}

function renderSidebar(
  initial: EditableContact | null,
  { dir }: { dir?: 'rtl' } = {}
) {
  const handlers = {
    onUpdate: vi.fn(),
    onSave: vi.fn(),
    onClose: vi.fn(),
    onDelete: vi.fn(),
  };
  const view = render(
    <TooltipProvider>
      <div dir={dir}>
        <Harness initial={initial} {...handlers} />
      </div>
    </TooltipProvider>
  );
  return { ...view, ...handlers };
}

describe('ContactDetailSidebar', () => {
  it('toggles a territory, saves after the debounce and flushes on close', async () => {
    const user = userEvent.setup();
    const { container, onUpdate, onSave, onClose } = renderSidebar(contact);

    expect(screen.getByRole('heading')).toHaveTextContent(
      contact.personName ?? ''
    );
    expect(screen.queryByRole('tablist')).toBeNull();
    await expectNoA11yViolations(container);
    await user.click(screen.getByRole('button', { name: 'UK' }));
    expect(onUpdate).toHaveBeenLastCalledWith({
      territories: [...contact.territories, 'UK'],
    });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1), {
      timeout: 2000,
    });
    await user.click(screen.getByRole('button', { name: 'Worldwide' }));
    expect(onUpdate).toHaveBeenLastCalledWith({ territories: ['Worldwide'] });
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('returns focus on Escape', async () => {
    const user = userEvent.setup();
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { onClose } = renderSidebar(contact);
    screen.getByRole('button', { name: 'Close' }).focus();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(opener).toHaveFocus();
    opener.remove();
  });
  it('offers editable properties on an empty record', () => {
    renderSidebar(peopleRailFixture('new').contact);
    expect(screen.getByText('Name')).toBeVisible();
    expect(screen.queryByText('Preferred')).toBeNull();
  });
});

it.each(['Name', 'Company', 'Email', 'Phone'])(
  'retains %s drafts while the parent refreshes',
  async label => {
    const user = userEvent.setup();
    const props = {
      initial: contact,
      onClose: vi.fn(),
      onUpdate: vi.fn(),
      onSave: vi.fn(),
      onDelete: vi.fn(),
    };
    const view = render(
      <TooltipProvider>
        <Harness {...props} />
      </TooltipProvider>
    );
    await user.click(
      screen.getByRole('button', { name: new RegExp('^Edit ' + label + ':') })
    );
    const field = screen.getByRole('textbox', { name: 'Edit ' + label });
    await user.clear(field);
    await user.type(field, 'Kite');
    view.rerender(
      <TooltipProvider>
        <Harness {...props} />
      </TooltipProvider>
    );
    expect(field).toHaveValue('Kite');
    expect(field).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(props.onSave).not.toHaveBeenCalled();
  }
);

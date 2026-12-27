import { describe, expect, it, vi } from 'vitest';

import { buildContactActions } from './contact-actions';

describe('contact actions', () => {
  it.each([
    [
      'nova@example.org',
      '+12025550111',
      ['Edit', 'Email', 'Call', 'Copy Email', 'Copy Phone', '|', 'Delete…'],
    ],
    ['nova@example.org', '', ['Edit', 'Email', 'Copy Email', '|', 'Delete…']],
    ['', '+12025550111', ['Edit', 'Call', 'Copy Phone', '|', 'Delete…']],
    ['', '', ['Edit', '|', 'Delete…']],
  ] as const)(
    'exposes only available channels for %s %s',
    (email, phone, labels) => {
      const contact = { email, phone } as Parameters<
        typeof buildContactActions
      >[0];
      const onEdit = vi.fn(),
        onDelete = vi.fn();
      const items = buildContactActions(contact, { onEdit, onDelete });
      expect(items.map(item => ('label' in item ? item.label : '|'))).toEqual(
        labels
      );
      const edit = items[0];
      if (edit && 'onClick' in edit) edit.onClick();
      expect(onEdit).toHaveBeenCalledWith(contact);
      expect(onDelete).not.toHaveBeenCalled();
    }
  );
});

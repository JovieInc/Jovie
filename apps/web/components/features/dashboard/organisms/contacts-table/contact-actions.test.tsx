import { expect, it, vi } from 'vitest';
import { peopleRailFixture } from '@/tests/fixtures/people-rail-fixtures';
import { buildContactActions } from './contact-actions';

it('only offers reachable channels and deletes the selected contact', () => {
  const onDelete = vi.fn();
  const contact = peopleRailFixture('full').contact;
  const items = buildContactActions(contact, { onDelete });
  expect(items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'open-email' }),
      expect.objectContaining({ id: 'open-phone' }),
    ])
  );
  const action = items.find(item => 'id' in item && item.id === 'delete');
  if (action && 'onClick' in action) action.onClick?.();
  expect(onDelete).toHaveBeenCalledWith(contact);
  expect(
    buildContactActions(peopleRailFixture('new').contact, { onDelete })
  ).toEqual([expect.objectContaining({ id: 'delete' })]);
});

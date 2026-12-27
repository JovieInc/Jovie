import { expect, it, vi } from 'vitest';
import { makeRailFixtures } from '@/tests/fixtures/right-rail-tasks-chat';
import { buildTourDateActions } from './tour-date-actions';

it('only saves an active editor draft', () => {
  const { show } = makeRailFixtures('new');
  const handlers = { onEdit: vi.fn(), onDelete: vi.fn() };
  const run = vi.fn();
  expect(
    buildTourDateActions(show, handlers).flatMap(item =>
      'id' in item ? [item.id] : []
    )
  ).toEqual(['edit', 'delete']);
  const actions = buildTourDateActions(show, {
    ...handlers,
    save: { run, disabled: false, pending: false },
  });
  const save = actions.find(item => 'id' in item && item.id === 'save');
  if (save && 'onClick' in save) save.onClick?.();
  expect(run).toHaveBeenCalledOnce();
});

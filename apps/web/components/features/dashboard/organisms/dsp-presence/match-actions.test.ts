import { expect, it, vi } from 'vitest';
import { peopleRailFixture } from '@/tests/fixtures/people-rail-fixtures';
import { buildMatchActions } from './match-actions';

it('guards platform changes by selection, status and pending mutation', () => {
  const callbacks = {
    enabled: true,
    busy: false,
    confirm: vi.fn(),
    reject: vi.fn(),
    remove: vi.fn(),
  };
  const suggested = peopleRailFixture('new').match;
  const linked = peopleRailFixture('full').match;
  expect(
    buildMatchActions(suggested, { ...callbacks, enabled: false })
  ).toEqual([]);
  expect(
    buildMatchActions(suggested, { ...callbacks, busy: true })
  ).toMatchObject([
    { id: 'confirm', disabled: true },
    { id: 'reject', disabled: true },
  ]);
  const actions = buildMatchActions(linked, callbacks);
  expect(actions).toMatchObject([
    { id: 'open' },
    { id: 'remove', destructive: true },
  ]);
  for (const action of actions)
    if ('onClick' in action && action.id === 'remove') action.onClick();
  expect(callbacks.remove).toHaveBeenCalledWith(linked);
});

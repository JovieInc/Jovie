import { describe, expect, it } from 'vitest';
import { isEntitlementDenied } from './action-result';

describe('serialized entitlement denial classifier', () => {
  it.each(['TASKS_WORKSPACE_LOCKED', 'RELEASE_PLAN_LOCKED'])(
    'recognizes the typed %s result after JSON serialization',
    code => {
      expect(
        isEntitlementDenied(
          JSON.parse(JSON.stringify({ status: 'locked', code }))
        )
      ).toBe(true);
    }
  );
  it.each([
    null,
    undefined,
    'locked',
    {},
    { status: 'locked' },
    { code: 'TASKS_WORKSPACE_LOCKED' },
    { status: 'locked', code: 'UNKNOWN' },
    new Error('Tasks requires a Pro plan.'),
    { activeTodoCount: 6 },
  ])('does not hide unrelated results or errors: %j', value => {
    expect(isEntitlementDenied(value)).toBe(false);
  });
});

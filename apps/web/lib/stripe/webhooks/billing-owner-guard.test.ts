import { expect, it } from 'vitest';

const handlers = import.meta.glob<string>(
  ['./base-handler.ts', './handlers/**/*.ts', '!./handlers/**/*.test.ts'],
  { eager: true, query: '?raw', import: 'default' }
);

it('routes every billing update with a missing owner to reconciliation', () => {
  expect(Object.keys(handlers)).toContain('./base-handler.ts');
  for (const [path, source] of Object.entries(handlers)) {
    // Check each call independently, including multiple updates in one handler.
    const updates = source.split(/\bupdateUserBillingStatus\s*\(/).slice(1);
    for (const update of updates) {
      expect(update, path).toMatch(
        /\}\);\s*if \(result\.userNotFound\) \{\s*throw ownerNotFoundError\(/
      );
    }
  }
});

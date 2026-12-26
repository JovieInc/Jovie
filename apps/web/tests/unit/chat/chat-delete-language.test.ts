import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('never describes permanent conversation deletion as archiving', () => {
  const callers = globSync('{app,components,hooks,lib}/**/*.{ts,tsx}')
    .filter(path => !/\.(test|stories|spec)\./.test(path))
    .filter(path => {
      const source = readFileSync(path, 'utf8');
      if (!/(?<!function )useDeleteConversationMutation\s*\(/.test(source))
        return false;
      expect(source, path).not.toMatch(/archiv/i);
      return true;
    });
  expect(callers.length).toBeGreaterThan(0);
});

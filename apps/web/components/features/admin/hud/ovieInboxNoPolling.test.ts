import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = (file: string) => readFileSync(resolve(here, file), 'utf8');

// JOV-16598: the Ovie inbox refreshes on the founder's own actions, on window
// focus and on Refresh. A timer that re-reads it must not come back.
const INBOX_CLIENT_FILES = [
  'OvieInbox.tsx',
  'OvieComposerDock.tsx',
  'useOvieInboxDecisions.ts',
];

describe('Ovie inbox has no polling', () => {
  it.each(INBOX_CLIENT_FILES)('%s sets no refetch interval or timer', file => {
    const text = source(file);
    expect(text).not.toMatch(/refetchInterval/);
    expect(text).not.toMatch(/setInterval/);
  });

  it('keeps the shared display clock away from inbox data', () => {
    const text = source('useNowMinute.ts');
    expect(text).not.toMatch(/fetch\(/);
    expect(text).not.toMatch(/refetch/);
    expect(text).not.toMatch(/invalidateQueries/);
  });
});

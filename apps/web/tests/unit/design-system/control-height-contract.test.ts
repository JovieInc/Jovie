import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..'
);

function source(relativePath: string): string {
  return readFileSync(join(WEB_ROOT, relativePath), 'utf8');
}

// The rendered control-height spec covers standard and header faces separately.
describe('desktop control height contract', () => {
  it('keeps the shared small control token at 28px', () => {
    expect(source('styles/design-system.css')).toContain(
      '--app-shell-control-height-sm: 28px'
    );
  });

  it('gives drawer title bars the page header height', () => {
    expect(
      source('components/molecules/drawer/EntitySidebarShell.tsx')
    ).toContain("'min-h-(--app-shell-header-height)'");
  });
});

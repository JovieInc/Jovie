import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';

const WEB_ROOT = process.cwd();

function read(relativePath: string) {
  return readFileSync(join(WEB_ROOT, relativePath), 'utf8');
}

describe('primary table pane-edge contract (JOV-12565)', () => {
  it('drops only the horizontal route inset for table-marked shell content', () => {
    const { container } = render(
      <AppShellFrame sidebar={null} main={<div>Route</div>} />
    );
    const inset = container.querySelector('[data-app-shell-content-inset]');
    expect(inset).not.toBeNull();
    // Block inset and non-table content keep the shell gap...
    expect(inset).toHaveClass('p-(--app-shell-content-inset)');
    // ...and only table-marked content loses the x inset.
    // CSS modules are identity-mapped in tests; the rule itself is asserted below.
    expect(inset?.className).toContain('routeInset');
    expect(inset?.className).not.toMatch(/(^|\s)px-0(\s|$)/);
    expect(inset?.className).not.toMatch(/(^|\s)p-0(\s|$)/);
  });

  it('keeps the unconditional inset off flush content and never zeroes vertical spacing', () => {
    const { container } = render(
      <AppShellFrame flushContent sidebar={null} main={<div>Route</div>} />
    );
    const inset = container.querySelector('[data-app-shell-content-inset]');
    expect(inset).not.toHaveClass('p-(--app-shell-content-inset)');
    expect(inset?.className).not.toContain('routeInset');
  });

  it('scopes the x-inset override to the table marker and keeps block spacing', () => {
    const css = read('components/organisms/AppShellFrame.module.css');
    expect(css).toMatch(
      /\.routeInset:has\(\[data-shell-surface-mode="table"\]\)\s*\{\s*padding-inline:\s*0;\s*\}/
    );
    expect(css).not.toMatch(/padding(-block|-top|-bottom)?:/);
  });

  it.each([
    'app/app/(shell)/links/page.tsx',
    'app/app/(shell)/contacts/page.tsx',
  ])('%s marks its primary table surface', relativePath => {
    expect(read(relativePath)).toContain("surfaceMode='table'");
  });

  it.each([
    'app/app/(shell)/profiles/ProfilesWorkspace.tsx',
    'app/app/(shell)/profiles/ProfilesRouteSkeleton.tsx',
  ])('%s table wrapper has no centered max-width cap', relativePath => {
    const source = read(relativePath);
    expect(source).toContain("surfaceMode='table'");
    expect(source).not.toMatch(/maxWidth=['"{](?!full)/);
    expect(source).not.toMatch(
      /\bmax-w-(?!full\b|none\b)(\d?[a-z]*xl|screen|\()/
    );
    expect(source).not.toMatch(/\bmx-auto\b/);
  });

  it('keeps Presence identity container styles free of a width cap', () => {
    const css = read(
      'components/features/presence/presence-workspace.module.css'
    );
    const block = css.match(/\.identityContainer\s*\{[^}]*\}/)?.[0] ?? '';
    expect(block).not.toMatch(/max-width|margin-inline|margin:\s*0 auto/);
  });
});

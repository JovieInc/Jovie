import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { libraryApprovalStatusClasses } from '@/lib/library/approval-status';
import {
  releaseStatusClasses,
  releaseStatusDotClasses,
} from '@/lib/library/release-status';

// Regression guards for #12317 (Library/right-rail System B compliance):
// distinct badge accents, pill / hover-circle buttons, provider icons.

function textToken(classes: string): string {
  return classes.split(/\s+/).find(token => token.startsWith('text-')) ?? '';
}

const repoRoot = process.cwd();
const readSource = (path: string) => readFileSync(join(repoRoot, path), 'utf8');

describe('library badge accents (no two semantic badges share one color)', () => {
  it('gives released and scheduled distinct accents', () => {
    expect(releaseStatusClasses('released')).toContain('text-accent');
    expect(releaseStatusClasses('scheduled')).toContain('text-info');
    expect(textToken(releaseStatusClasses('released'))).not.toBe(
      textToken(releaseStatusClasses('scheduled'))
    );
  });

  it('does not reuse approval "approved" accent for "released" accent', () => {
    // #12317: approved uses accent-purple, released uses accent — must differ.
    const approved = textToken(libraryApprovalStatusClasses('approved'));
    const released = textToken(releaseStatusClasses('released'));
    expect(approved).toBe('text-accent-purple');
    expect(released).toBe('text-accent');
    expect(released).not.toBe(approved);
  });

  it('keeps the status dot aligned with the badge accent', () => {
    expect(releaseStatusDotClasses('released')).toBe('bg-accent');
    expect(releaseStatusDotClasses('scheduled')).toBe('bg-info');
  });
});

describe('library right-rail System B structural compliance', () => {
  const surface = readSource('app/app/(shell)/library/LibrarySurface.tsx');
  const css = readSource('styles/system-b-app.css');

  it('renders provider rows (drawer + rail filter) with brand provider icons', () => {
    // Both the drawer Providers list and the rail Providers filter rows.
    expect(surface.match(/<ProviderIcon/g)?.length ?? 0).toBeGreaterThanOrEqual(
      2
    );
    // No generic Music2 standing in for a specific provider.
    expect(surface).not.toContain('icon={Music2}');
    expect(surface).not.toMatch(
      /<Music2 className='h-3\.5 w-3\.5 text-tertiary-token' \/>\s*\n\s*<span className='min-w-0 flex-1 truncate'>/
    );
  });

  it('keeps remaining library action buttons pill-shaped and retires old icon button CSS', () => {
    expect(css).toMatch(
      /:where\(\.system-b-library-action\)\s*\{\s*border-radius: var\(--radius-full\);/
    );
    expect(css).not.toContain('system-b-library-icon-button');
  });

  it('does not compete with ArtworkFrame for release-art border-radius', () => {
    // Unlayered route CSS beats @layer utilities; shell must not set radius.
    // Rendered cascade proof (old-css red / new-css green) is in
    // storybook-library-density.spec.ts — these are source locks only.
    expect(css).not.toMatch(
      /:where\(\.system-b-library-artwork-shell\)[\s\S]{0,320}border-radius:/
    );
    expect(css).toMatch(
      /:where\(\.system-b-library-status-pill\),\s*:where\(\.system-b-library-count-pill\)/
    );
    expect(css).toMatch(
      /:where\(\.system-b-library-artwork-shell\),\s*:where\(\.system-b-library-card-artwork\),\s*:where\(\.system-b-library-drawer-artwork\)\s*\{\s*background:/
    );
    const artworkFrame = readSource('components/atoms/ArtworkFrame.tsx');
    const tokens = readSource('styles/generated/design-tokens.css');
    expect(artworkFrame).toMatch(/thumbnail:\s*2/);
    expect(artworkFrame).toMatch(
      /if \(scale === 'thumbnail'\) return 'rounded-xs'/
    );
    expect(tokens).toMatch(/--radius-xs:\s*2px;/);
    expect(tokens).toMatch(/--radius-md:\s*10px;/);
  });

  it('keeps Type labels off the Title fluid-cell shrink recipe', () => {
    const columns = readSource(
      'components/features/library/library-catalog-columns.tsx'
    );
    const typeCell = columns.slice(
      columns.indexOf("id: 'type'"),
      columns.indexOf("id: 'length'")
    );
    expect(typeCell).toContain('formatLibraryItemType');
    expect(typeCell).toContain('whitespace-nowrap');
    // Comment may name the forbidden class; the className string must not.
    expect(typeCell).toMatch(
      /className='system-b-library-meta-text block truncate whitespace-nowrap text-tertiary-token'/
    );
    expect(typeCell).not.toMatch(
      /className='[^']*system-b-library-fluid-cell[^']*'/
    );
  });

  it('edits approval status inline in Details without a native select', () => {
    expect(surface).toContain("label: 'Approval Status'");
    expect(surface).toContain("label='Approval'");
    expect(surface).toContain("className='sr-only'>Approval Status:</span>");
    expect(surface).toContain('ApprovalStatusEditor');
    expect(surface).not.toMatch(/<DrawerSection[^>]*title='Approval'/);
    expect(surface).not.toMatch(/<select[^>]*library-approval-status-select/);
    expect(surface).toContain(
      '<DropdownMenuRadioGroup value={asset.approvalStatus}>'
    );
  });

  it('folds Release + Approval into one glyph and edits Approval once in Details (#10384 / JOV-3333)', () => {
    // Tiles, rows, table and inspector share the one status glyph.
    expect(surface).toContain('LibraryStatusGlyph');
    expect(surface).not.toContain('library-card-status-stack-');
    expect(surface).not.toContain('ApprovalStatusCell');
    expect(surface).not.toContain("header: 'Approval'");
    // Filter rail + pill matching still expose approval as a filter axis.
    // JOV-8792: the unmounted header-search adapter was the only
    // `allowedFields` list that named approval. Views must not bring it back.
    expect(surface).toMatch(
      /label: 'Approval Status',\s+options: approvalStatuses\.map/
    );
    expect(surface).toContain(
      'approvalStatuses: toggleSet(filters.approvalStatuses, status)'
    );
    expect(surface).toContain('...facets,');
    expect(surface).toContain(
      '<FilterSection key={group.label} label={group.label}>'
    );
    expect(surface).toContain('<CommonDropdown');
    expect(surface).toContain('onCheckedChange: option.onClick');
    expect(surface).toContain("case 'approval':");
    expect(surface).toMatch(/case 'approval':[\s\S]*?asset\.approvalStatus/);
    expect(surface).not.toContain('allowedFields:');
    // Editable approval lives only in ApprovalStatusEditor under Details.
    expect(surface).toContain('ApprovalStatusEditor');
  });
});

describe('library sources feeding the system-b-app.css Tailwind build', () => {
  it('never emit a zero-width utility that would collapse the shell right rail', () => {
    // That build's utilities load after the global sheet, so a zero-width
    // utility here overrides the rail's lg:w-fit and hides the inspector.
    for (const path of [
      'app/app/(shell)/library/LibrarySurface.tsx',
      'components/features/library/library-catalog-columns.tsx',
    ]) {
      const source = readSource(path);
      expect(source).not.toMatch(/['"\s`]w-0['"\s`]/u);
      expect(source).not.toContain('[width:0');
    }
    expect(readSource('styles/system-b-app.css')).toMatch(
      /:where\(\.system-b-library-fluid-cell\)\s*\{\s*width: 0;\s*min-width: 100%;/u
    );
  });
});

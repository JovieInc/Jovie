import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = process.cwd();

function readSource(path: string) {
  return readFileSync(join(repoRoot, path), 'utf8');
}

describe('library share action System B styling', () => {
  const creatorSource = readSource(
    'components/features/library-share/LibraryShareDropCreator.tsx'
  );
  const gateSource = readSource(
    'components/features/library-share/LibrarySharePassphraseGate.tsx'
  );
  const assetShareUrlCellSource = readSource(
    'components/features/library-asset-share/LibraryAssetShareUrlCell.tsx'
  );
  const assetSharePanelSource = readSource(
    'components/features/library-asset-share/LibraryAssetSharePanel.tsx'
  );

  it('keeps central share actions on neutral primary button tokens', () => {
    for (const source of [creatorSource, gateSource]) {
      expect(source).not.toContain('bg-primary-token');
      expect(source).not.toContain('text-inverse-token');
      expect(source).not.toContain('bg-accent');
      expect(source).not.toContain('text-on-accent');
      expect(source).not.toContain('text-accent-foreground');

      // DS Button call sites carry the neutral primary through the atom's
      // `primary` variant; raw token strings only remain where the file still
      // ships a bare element.
      expect(source).toMatch(/variant='primary'|bg-btn-primary/);
    }
  });

  it('uses canonical secondary buttons for the live Library copy and revoke actions', () => {
    for (const source of [creatorSource, assetShareUrlCellSource]) {
      expect(source).not.toContain("variant='outline'");
      expect(source).toContain("variant='secondary'");
    }

    expect(assetSharePanelSource).not.toContain("variant='outline'");
    expect(assetSharePanelSource).toContain('OverflowMenu');
    expect(assetSharePanelSource).toContain('CopyableUrlRow');
  });
});

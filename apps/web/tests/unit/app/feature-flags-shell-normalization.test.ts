import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function findSourceFile(...candidates: string[]): string {
  const found = candidates.find(candidate => existsSync(candidate));
  if (!found) {
    throw new Error(
      `Could not find source file. Checked: ${candidates.join(', ')}`
    );
  }
  return found;
}

const ADMIN_FEATURES_PAGE = findSourceFile(
  resolve(process.cwd(), 'app/app/(shell)/admin/features/page.tsx'),
  resolve(process.cwd(), 'apps/web/app/app/(shell)/admin/features/page.tsx')
);
describe('feature flags shell normalization', () => {
  it('keeps the canonical route as a retirement notice', () => {
    const source = readFileSync(ADMIN_FEATURES_PAGE, 'utf8');

    expect(source).not.toContain('AdminFeaturesTable');
    expect(source).not.toContain('FeatureFlagAuditSection');
    expect(source).toContain("testId='admin-features-page'");
    expect(source).toContain("title='Feature Flags Retired'");
  });
});

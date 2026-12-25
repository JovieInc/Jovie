// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Existing read projections, fixtures and unrelated public objects only.
// A lower count passes. Never add a creator-profile writer to this list.
const baseline: Record<string, number> = {
  'app/[username]/[slug]/_lib/screen-cert-fixture.ts': 1,
  'app/app/(shell)/profiles/presence-removal-test-fixtures.ts': 1,
  'app/app/(shell)/profiles/profiles-workspace-fixtures.ts': 1,
  'app/sitemap.ts': 1,
  'app/api/celebration-card/[username]/route.tsx': 1,
  'app/app/(shell)/dashboard/actions/dashboard-data.ts': 1,
  'components/features/demo/mock-dashboard-data.ts': 1,
  'lib/chatgpt/directory/contract.ts': 1,
  'lib/connectors/social-replies/youtube.ts': 3,
  'lib/featured-creators.ts': 3,
};

function addedWrites(path: string, source: string) {
  if (!source.includes('isPublic') || !source.includes('true')) return 0;
  let writes = 0;
  function visit(node: ts.Node) {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText().replaceAll(/['"]/g, '') === 'isPublic' &&
      node.initializer.kind === ts.SyntaxKind.TrueKeyword
    )
      writes++;
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      /(?:^|\.)isPublic$|\[['"]isPublic['"]\]$/.test(node.left.getText()) &&
      node.right.kind === ts.SyntaxKind.TrueKeyword
    )
      writes++;
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
  return Math.max(0, writes - (baseline[path] ?? 0));
}

describe('creator profile publication', () => {
  it('only allows the shared decision to add public writes', () => {
    const files = execFileSync(
      'git',
      ['ls-files', '-z', '--', 'app', 'lib', 'components'],
      { encoding: 'utf8' }
    ).split('\0');
    const violations = files.filter(
      path =>
        /\.tsx?$/.test(path) &&
        !/\.(test|spec|stories)\./.test(path) &&
        path !== 'lib/profile/publication.ts' &&
        addedWrites(path, readFileSync(path, 'utf8')) > 0
    );
    expect(violations).toEqual([]);
  });

  it('rejects additions in new and grandfathered files and allows cleanup', () => {
    const write = 'db.update(table).set({ isPublic: true })';
    expect(addedWrites('app/new/route.ts', write)).toBe(1);
    expect(addedWrites('app/sitemap.ts', write.repeat(2))).toBe(1);
    expect(addedWrites('app/sitemap.ts', '')).toBe(0);
  });
});

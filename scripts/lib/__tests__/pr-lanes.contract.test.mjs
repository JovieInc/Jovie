import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import { MARKETING_PATH_PREFIXES } from '../marketing-fast-track.mjs';
import {
  classifyPrLane,
  LANE_NAMES,
  LANES,
  laneOfPath,
  MAX_CLASSIFIED_FILES,
} from '../pr-lanes.mjs';

describe('laneOfPath', () => {
  test('maps each product surface to its own lane, longest prefix first', () => {
    assert.equal(
      laneOfPath('apps/web/components/marketing/Hero.tsx'),
      LANES.MARKETING
    );
    assert.equal(
      laneOfPath('apps/web/app/(marketing)/pricing/page.tsx'),
      LANES.MARKETING
    );
    assert.equal(laneOfPath('apps/web/app/app/settings/page.tsx'), LANES.WEB);
    assert.equal(laneOfPath('apps/ios/Jovie/App.swift'), LANES.IOS);
    assert.equal(laneOfPath('fastlane/Fastfile'), LANES.IOS);
    assert.equal(laneOfPath('apps/macos/Sources/Main.swift'), LANES.MACOS);
    assert.equal(laneOfPath('apps/ovie/src/index.ts'), LANES.MACOS);
    assert.equal(laneOfPath('.github/workflows/ci.yml'), LANES.CI);
    assert.equal(laneOfPath('scripts/lib/open-pr-cap.mjs'), LANES.FLEET);
    assert.equal(laneOfPath('canon/ownership.json'), LANES.FLEET);
  });

  test('every marketing fast-track prefix is the marketing lane (one path map)', () => {
    for (const prefix of MARKETING_PATH_PREFIXES)
      assert.equal(laneOfPath(`${prefix}x.tsx`), LANES.MARKETING, prefix);
  });

  test('lockfile, root config, shared packages and unknown paths are shared', () => {
    for (const path of [
      'pnpm-lock.yaml',
      'package.json',
      'turbo.json',
      'packages/ui/Button.tsx',
      'lib/x.ts',
      'apps/web/../x',
      '',
    ])
      assert.equal(laneOfPath(path), LANES.SHARED, path);
  });
});

describe('classifyPrLane', () => {
  test('one lane, docs riding along, and docs-only', () => {
    assert.equal(
      classifyPrLane(['apps/ios/a.swift', 'docs/ios.md', 'README.md']).lane,
      LANES.IOS
    );
    assert.deepEqual(classifyPrLane(['docs/a.md', 'CHANGELOG.md']), {
      lane: LANES.FLEET,
      reason: 'docs-only',
      touched: [],
    });
  });

  test('marketing plus web is web, CI plus fleet is CI, any other mix is shared', () => {
    assert.equal(
      classifyPrLane([
        'apps/web/components/homepage/A.tsx',
        'apps/web/lib/b.ts',
      ]).lane,
      LANES.WEB
    );
    assert.equal(
      classifyPrLane(['.github/workflows/a.yml', 'scripts/a.mjs']).lane,
      LANES.CI
    );
    const mixed = classifyPrLane(['apps/web/lib/a.ts', 'apps/ios/b.swift']);
    assert.deepEqual([mixed.lane, mixed.reason], [LANES.SHARED, 'spans-lanes']);
    assert.equal(
      classifyPrLane(['apps/web/lib/a.ts', 'pnpm-lock.yaml']).lane,
      LANES.SHARED
    );
  });

  test('reads REST and GraphQL file shapes, including the pre-rename path', () => {
    assert.equal(
      classifyPrLane([{ path: 'apps/ios/a.swift' }]).lane,
      LANES.IOS
    );
    assert.equal(
      classifyPrLane([
        { filename: 'apps/ios/a.swift', previous_filename: 'apps/web/a.ts' },
      ]).lane,
      LANES.SHARED
    );
  });

  test('fails closed onto shared with no files or more than one page', () => {
    assert.equal(classifyPrLane([]).lane, LANES.SHARED);
    assert.equal(
      classifyPrLane(['apps/ios/a.swift'], {
        changedFiles: MAX_CLASSIFIED_FILES + 1,
      }).reason,
      'too-many-files'
    );
  });

  test('every lane the classifier returns is a named lane', () => {
    for (const files of [
      ['apps/web/a'],
      ['apps/ios/a'],
      ['apps/macos/a'],
      ['.github/a'],
      ['scripts/a'],
      ['docs/a.md'],
      ['x'],
    ])
      assert.ok(LANE_NAMES.includes(classifyPrLane(files).lane));
  });
});

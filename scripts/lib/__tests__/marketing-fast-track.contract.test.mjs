import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  classifyMarketingFiles,
  isMarketingJumpPr,
  isMarketingPath,
  MARKETING_FAST_TRACK_LABEL,
  MARKETING_PATH_PREFIXES,
  MAX_MARKETING_FILES,
  planMarketingLabelChange,
} from '../marketing-fast-track.mjs';

const labeled = names => ({ number: 7, labels: names.map(name => ({ name })) });

describe('marketing paths', () => {
  test('covers the design gate prefixes', async () => {
    const { readFileSync } = await import('node:fs');
    const gate = readFileSync(
      new URL('../../lanes/design_gate.py', import.meta.url),
      'utf8'
    );
    const block = /GATED_PATH_PREFIXES = \(([\s\S]*?)\n\)/.exec(gate)[1];
    const prefixes = [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
    assert.ok(prefixes.length >= 4);
    for (const prefix of prefixes) {
      assert.ok(MARKETING_PATH_PREFIXES.includes(prefix), prefix);
    }
  });

  test('accepts marketing files and rejects shared or traversal paths', () => {
    assert.ok(isMarketingPath('apps/web/app/(home)/page.tsx'));
    assert.ok(isMarketingPath('apps/web/components/homepage/Hero.tsx'));
    assert.ok(!isMarketingPath('packages/ui/button.tsx'));
    assert.ok(!isMarketingPath('apps/web/app/(home)/../api/route.ts'));
    assert.ok(!isMarketingPath(''));
  });
});

describe('classifyMarketingFiles', () => {
  test('marketing-only when every file, renames included, is marketing', () => {
    assert.deepEqual(
      classifyMarketingFiles([
        { filename: 'apps/web/components/marketing/Hero.tsx' },
        {
          filename: 'apps/web/data/marketing/sections.ts',
          previous_filename: 'apps/web/data/marketing/old.ts',
        },
      ]),
      { marketingOnly: true, reason: 'marketing-only', outside: [] }
    );
  });

  test('one shared file or a rename from outside takes the PR out of the lane', () => {
    assert.equal(
      classifyMarketingFiles([
        { filename: 'apps/web/components/marketing/Hero.tsx' },
        { filename: '.github/workflows/ci.yml' },
      ]).marketingOnly,
      false
    );
    assert.deepEqual(
      classifyMarketingFiles([
        {
          filename: 'apps/web/components/marketing/Moved.tsx',
          previous_filename: 'apps/web/lib/auth.ts',
        },
      ]).outside,
      ['apps/web/lib/auth.ts']
    );
  });

  test('empty and oversized change sets are not marketing-only', () => {
    assert.equal(classifyMarketingFiles([]).reason, 'no-files');
    const many = Array.from({ length: MAX_MARKETING_FILES + 1 }, (_, i) => ({
      filename: `docs/marketing/f${i}.md`,
    }));
    assert.equal(classifyMarketingFiles(many).reason, 'too-many-files');
  });
});

describe('label plan', () => {
  test('adds when marketing-only, removes when not, otherwise no-op', () => {
    assert.deepEqual(
      planMarketingLabelChange(labeled([]), { marketingOnly: true }),
      {
        add: [MARKETING_FAST_TRACK_LABEL],
        remove: [],
      }
    );
    assert.deepEqual(
      planMarketingLabelChange(labeled([MARKETING_FAST_TRACK_LABEL]), {
        marketingOnly: false,
      }),
      { add: [], remove: [MARKETING_FAST_TRACK_LABEL] }
    );
    assert.deepEqual(
      planMarketingLabelChange(labeled([MARKETING_FAST_TRACK_LABEL]), {
        marketingOnly: true,
      }),
      { add: [], remove: [] }
    );
    assert.ok(isMarketingJumpPr(labeled(['Marketing-Fast-Track'])));
    assert.ok(!isMarketingJumpPr(labeled(['priority:marketing'])));
  });
});

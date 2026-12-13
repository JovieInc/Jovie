import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  findTsconfigBaseUrlViolations,
  TSCONFIG_NO_BASEURL_INVARIANT,
} from './tsconfig-no-baseurl.mjs';

describe(TSCONFIG_NO_BASEURL_INVARIANT, () => {
  it('passes on the repository root checkout', () => {
    assert.deepEqual(findTsconfigBaseUrlViolations(), []);
  });

  it('flags tsconfig files that still declare baseUrl', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsconfig-baseurl-'));
    mkdirSync(join(dir, 'apps', 'web'), { recursive: true });
    writeFileSync(
      join(dir, 'apps', 'web', 'tsconfig.json'),
      '{"compilerOptions":{"baseUrl":"."}}'
    );
    assert.deepEqual(findTsconfigBaseUrlViolations(dir), [
      'apps/web/tsconfig.json',
    ]);
  });
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  extractStateMatrixStories,
  validateStateMatrixCertSync,
} from '../../design/state-matrix-cert-sync.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

describe('state-matrix-cert-sync', () => {
  it('parses Story and Primitive columns from state-matrix.md', () => {
    const md = readFileSync(
      join(ROOT, 'docs/design-system/state-matrix.md'),
      'utf8'
    );
    const rows = extractStateMatrixStories(md);
    assert.ok(rows.length >= 10);
    const disabled = rows.find(
      r => r.state === 'Disabled' && r.story.includes('Button')
    );
    assert.ok(disabled?.primitive?.includes('button.tsx'));
  });

  it('validates a sample of matrix rows against repo stories', () => {
    const result = validateStateMatrixCertSync(ROOT, {
      limit: 25,
      shadcnOnly: true,
    });
    assert.ok(result.checked > 0);
    if (!result.ok) {
      assert.fail(result.errors.slice(0, 5).join('\n'));
    }
  });
});
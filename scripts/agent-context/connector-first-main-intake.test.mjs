import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const intakePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'connector-first-main-intake.mjs'
);

test('main intake attaches dedupe marker inside evidence comment body', () => {
  const source = readFileSync(intakePath, 'utf8');
  assert.match(
    source,
    /body: evidenceBody\(f, runUrl, evidenceMarker\)/,
    'evidence marker must be passed into comment body for Linear dedupe'
  );
  assert.match(
    source,
    /\$\{evidenceMarker\}/,
    'evidence marker must appear in posted comment text'
  );
});

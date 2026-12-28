import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { MANIFEST, ROOT } from './native-design-system.mjs';
import {
  MOTION_END,
  MOTION_START,
  projectedMotion,
  replaceMotionProjection,
  rootToken,
} from './native-design-system-motion.mjs';

const manifest = JSON.parse(readFileSync(resolve(ROOT, MANIFEST), 'utf8'));
const css = readFileSync(resolve(ROOT, manifest.semantics), 'utf8');

const sample = ':root { --fade-press: 0.72; }';

test('rootToken resolves a token from :root only', () => {
  assert.equal(rootToken(sample, '--fade-press'), '0.72');
  assert.equal(
    rootToken(
      ':root.dark { --fade-press: 0.5; }\n:root { --fade-press: 0.98; }',
      '--fade-press'
    ),
    '0.98'
  );
  assert.throws(
    () =>
      rootToken(
        ':root { --fade-press: 0.98; }\n:root { --fade-press: 0.96; }',
        '--fade-press'
      ),
    /Conflicting/
  );
  assert.throws(() => rootToken(css, 'scale-press'), /CSS token/);
});

test('no press scale is projected: a press dims and never scales', () => {
  assert.deepEqual(manifest.motionBindings, []);
  assert.equal(
    projectedMotion(manifest.motionBindings, css),
    `${MOTION_START}\n${MOTION_END}`
  );
});

test('motion projection binds a scalar to its web token', () => {
  const output = projectedMotion([['pressFade', '--fade-press']], sample);
  assert.ok(output.includes('/// Source: --fade-press'));
  assert.ok(output.includes('static let pressFade: CGFloat = 0.72'));
  assert.throws(() => projectedMotion(undefined, sample), /required/);
  assert.throws(
    () => projectedMotion([['pressFade', 'fade-press']], sample),
    /CSS token/
  );
  assert.throws(
    () => projectedMotion([['pressFade', '--missing-token']], sample),
    /Missing/
  );
  assert.throws(
    () =>
      projectedMotion(
        [['pressFade', '--fade-press']],
        ':root { --fade-press: 12px; }'
      ),
    /Unsupported/
  );
  assert.throws(
    () =>
      projectedMotion(
        [
          ['pressFade', '--fade-press'],
          ['pressFade', '--fade-press'],
        ],
        sample
      ),
    /Duplicate/
  );
});

test('motion boundary replace is exact and catches stale native press scales', () => {
  const projection = projectedMotion(manifest.motionBindings, css);
  const source = `enum JovieMotion {\n${MOTION_START}\n  static let pressScale: CGFloat = 0.96\n${MOTION_END}\n}`;
  const green = replaceMotionProjection(source, projection);
  assert.doesNotMatch(green, /pressScale/);
  assert.equal(replaceMotionProjection(green, projection), green);
  assert.throws(
    () => replaceMotionProjection(source + MOTION_START, projection),
    /boundary/
  );
  assert.throws(
    () => replaceMotionProjection('no boundary', projection),
    /boundary/
  );
});

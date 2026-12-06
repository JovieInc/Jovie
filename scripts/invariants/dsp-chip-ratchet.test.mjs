import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compare,
  countSource,
  isScanned,
  scan,
  shrink,
} from './dsp-chip-ratchet.mjs';

const SAMPLE = [
  'export const A = () => (',
  '  <div>',
  '    <DspAvatarStack providers={p} />',
  '    <PlatformPill platform="spotify" />',
  '    <DspProviderIcon provider="spotify" />',
  '    <DspProviderIcon provider="spotify" showLabel />',
  '    <DspProviderIcon provider="spotify" showLabel={false} />',
  '    <DspBadgeStack providers={p} />',
  '  </div>',
  ');',
].join('\n');

test('counts rival atoms and labelled DSP icons only', () => {
  assert.equal(countSource(SAMPLE, 'apps/web/A.tsx'), 3);
});

test('scope skips tests, stories and non-TSX', () => {
  assert.equal(isScanned('apps/web/components/A.tsx'), true);
  assert.equal(isScanned('apps/web/components/A.test.tsx'), false);
  assert.equal(isScanned('apps/web/components/A.stories.tsx'), false);
  assert.equal(isScanned('scripts/x.tsx'), false);
});

test('scan keys counts by file and skips files without markers', () => {
  const files = { 'apps/web/A.tsx': SAMPLE, 'apps/web/B.tsx': '<div />' };
  assert.deepEqual(
    scan(Object.keys(files), f => files[f]),
    {
      'apps/web/A.tsx': 3,
    }
  );
});

test('a new usage fails; a drop is shrinkable and never grows the ledger', () => {
  const baseline = { total: 3, files: { 'apps/web/A.tsx': 3 } };
  assert.equal(
    compare({ 'apps/web/A.tsx': 3, 'apps/web/C.tsx': 1 }, baseline).violations
      .length,
    2
  );
  const down = { 'apps/web/A.tsx': 1 };
  assert.deepEqual(compare(down, baseline).violations, []);
  assert.equal(compare(down, baseline).shrinkable.length, 1);
  assert.deepEqual(shrink({ ...down, 'apps/web/C.tsx': 4 }, baseline).files, {
    'apps/web/A.tsx': 1,
  });
});

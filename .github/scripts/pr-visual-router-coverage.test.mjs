import assert from 'node:assert/strict';
import test from 'node:test';
import { coverage, targets } from './pr-visual-router-coverage.mjs';

const reach = {
  homeFiles: new Set(['home.tsx']),
  screenFiles: new Set(['card.tsx']),
};
const plans = {
  'home.tsx': { shouldReview: true, routes: ['/'] },
  'card.tsx': { shouldReview: false },
  'job.ts': { shouldReview: false },
  'chat.tsx': { shouldReview: true, routes: ['/'] },
  'settings.tsx': { shouldReview: true, routes: ['/app/settings'] },
};

test('counts each way a file can miss its screen', () => {
  assert.deepEqual(
    coverage(Object.keys(plans), reach, ([f]) => plans[f]),
    {
      files: 5,
      unplaced: 0,
      wrongHome: 1,
      skippedOnScreen: 1,
    }
  );
});

test('the real router still blocks a component nothing places', () => {
  const orphan = 'apps/web/components/features/zz-orphan/ZzOrphan.tsx';
  assert.equal(coverage([orphan], reach).unplaced, 1);
});

test('the skipped limit grows with the app, the others do not', () => {
  assert.equal(targets(8690).skippedOnScreen, 521);
  assert.equal(targets(20000).unplaced, targets(8690).unplaced);
});

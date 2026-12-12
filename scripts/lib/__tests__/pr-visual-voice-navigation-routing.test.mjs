import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const voiceNavigation = [
  'apps/web/lib/voice-gateway/navigation-request.ts',
  'apps/web/lib/voice-gateway/navigation-tool.ts',
  'apps/web/lib/voice-gateway/use-voice-navigation.ts',
];

test('voice navigation logic emits no rendered surface', () => {
  assert.deepEqual(routeChangedFiles(voiceNavigation), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('a neighboring voice component still requires an explicit capture route', () => {
  const file = 'apps/web/lib/voice-gateway/VoiceNavigationPanel.tsx';
  const routed = routeChangedFiles([...voiceNavigation, file]);
  assert.equal(routed.shouldReview, true);
  assert.equal(routed.review_status, 'unavailable');
  assert.deepEqual(routed.missingCoverage, [
    { file, reason: 'unsupported-surface' },
  ]);
});

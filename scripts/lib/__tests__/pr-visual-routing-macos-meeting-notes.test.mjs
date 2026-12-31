import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('MeetingNotes SPM library is non-rendering; macOS app Swift stays gated', () => {
  const library = [
    'apps/macos/MeetingNotes/Package.swift',
    'apps/macos/MeetingNotes/Sources/MeetingNotesCore/DualChannelMixer.swift',
    'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/DualChannelMixerTests.swift',
  ];
  assert.deepEqual(routeChangedFiles(library), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/macos/JovieMac/RootView.swift';
  assert.deepEqual(routeChangedFiles([...library, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

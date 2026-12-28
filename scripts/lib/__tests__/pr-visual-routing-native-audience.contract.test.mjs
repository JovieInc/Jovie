import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { nativeVisualSurfaces } from '../../../.github/scripts/pr-visual-native-surfaces.mjs';

// Split from pr-visual-routing-native.test.mjs to stay under the size-500 guard.

test('Audience needs both the numbers and the loading capture', () => {
  const file = 'apps/ios/Jovie/Features/Audience/AudienceHighlightsView.swift';
  assert.deepEqual(routeChangedFiles([file]).nativeScreens, [
    'ios-audience',
    'ios-audience-375',
    'ios-audience-large-text',
    'ios-audience-loading',
    'ios-audience-loading-375',
    'ios-audience-loading-large-text',
    'ios-empty-audience',
    'ios-failed-audience',
    'ios-failed-inbox',
    'ios-failed-page',
    'ios-offline-audience',
    'ios-offline-calendar',
    'ios-offline-chat',
    'ios-offline-inbox',
  ]);
  for (const file of nativeVisualSurfaces['ios-audience'].testFiles)
    assert.ok(existsSync(file));
});

test('the profile browser has an attached native capture', () => {
  const file =
    'apps/ios/Jovie/Features/Dashboard/PublicProfileBrowserView.swift';
  assert.deepEqual(routeChangedFiles([file]).nativeScreens, [
    'ios-failed-audience',
    'ios-failed-inbox',
    'ios-failed-page',
    'ios-public-profile',
    'ios-public-profile-375',
    'ios-public-profile-large-text',
    'ios-public-profile-scrolled',
  ]);
  for (const surface of Object.values(nativeVisualSurfaces)) {
    for (const testFile of surface.testFiles ?? []) {
      assert.ok(existsSync(testFile), testFile);
    }
  }
});

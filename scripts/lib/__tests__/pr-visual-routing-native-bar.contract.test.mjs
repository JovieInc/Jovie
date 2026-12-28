import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { nativeVisualSurfaces } from '../../../.github/scripts/pr-visual-native-surfaces.mjs';

// Split from pr-visual-routing-native.test.mjs to stay under the size-500 guard.

test('the shared bar exports every fixture at both widths and largest text', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/DesignSystem/JovieBar.swift',
  ]);
  const names = result.nativeScreens.map(
    screen => nativeVisualSurfaces[screen].attachment
  );
  for (const state of [
    'ask',
    'small',
    'approval',
    'undo',
    'listening',
    'question',
  ]) {
    for (const size of ['375', '402', 'largest']) {
      assert.ok(names.includes(`shared-bar-${state}-${size}`));
    }
  }
});

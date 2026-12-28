import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { nativeVisualSurfaces } from '../../../.github/scripts/pr-visual-native-surfaces.mjs';

const states = Object.entries(nativeVisualSurfaces).filter(([, surface]) =>
  surface.test?.startsWith('StateVisualUITests/')
);

test('every offline, failed and blocked state has its own capture', () => {
  const source = readFileSync(
    'apps/ios/JovieUITests/StateVisualUITests.swift',
    'utf8'
  );
  assert.equal(states.length, 18);
  for (const [name, { attachment, test: owner }] of states) {
    assert.ok(source.includes(`"${attachment.slice(10)}"`), name);
    assert.ok(source.includes(`func ${owner.split('/')[1]}()`), name);
  }
});

test('a shared state piece captures every state, a screen only its own', () => {
  const screens = file =>
    routeChangedFiles([`apps/ios/Jovie/${file}.swift`]).nativeScreens;
  const shared = screens('DesignSystem/JovieBar');
  for (const [name] of states) assert.ok(shared.includes(name), name);
  const lock = screens('Features/Auth/BiometricLockView');
  assert.ok(lock.includes('ios-app-cover'));
  assert.ok(!lock.includes('ios-offline-inbox'));
});

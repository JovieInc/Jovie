import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('shared native auth callers require iOS sign-in and both Mac approval views', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/App/MobileAuthReturn.swift',
    'apps/ios/Jovie/App/MobileBrowserAuthURLBuilder.swift',
    'apps/ios/Jovie/Core/AuthTokenExchange.swift',
    'apps/ios/Jovie/Core/NativeSessionRevoker.swift',
    'apps/ios/Jovie/Features/Auth/MobileAuthCoordinator.swift',
  ]);
  assert.deepEqual(result.nativeScreens, [
    'ios-auth',
    'mac-approval-home',
    'mac-approval-inbox',
  ]);
  assert.deepEqual(result.routes, []);
  assert.equal(result.missingCoverage, undefined);
});

test('iOS-only auth views still require only the signed-out iPhone screen', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/App/JovieApp.swift',
    'apps/ios/Jovie/App/LiveRootContainer.swift',
    'apps/ios/Jovie/Features/Auth/AuthScreen.swift',
  ]);
  assert.deepEqual(result.nativeScreens, ['ios-auth']);
  assert.deepEqual(result.routes, []);
  assert.equal(result.missingCoverage, undefined);
});
